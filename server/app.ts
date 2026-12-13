import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  bumpDbRevision,
  db,
  ensureDatabaseReady,
  exportSqlJsDatabaseBytes,
  getAdminPasswordState,
  getDbRevision,
  getLocalTodayDate,
  hashPassword,
  restoreSqlJsDatabaseBytes,
  verifyEnvSecret,
  verifyPassword,
  type DbUser,
  type OrderStatus,
  type PaymentStatus,
} from './db.js';
import {
  canSyncAcrossInstances,
  requireAuth,
  requireRole,
  signAuthToken,
  signDbSnapshot,
  verifyAndDecodeDbSnapshot,
  type AuthenticatedRequest,
} from './auth.js';

export const app = express();
app.set('trust proxy', 1);

// Prevent express.json() from hanging if a serverless runtime (e.g. Vercel) already parsed req.body
app.use((req, _res, next) => {
  const rawReq = req as Request & { _body?: boolean; readableEnded?: boolean };
  if (rawReq.body !== undefined && rawReq.readableEnded && !Buffer.isBuffer(rawReq.body)) {
    rawReq._body = true;
  }
  next();
});
app.use(express.json({ limit: '2mb' }));

let activeSyncTag = '';

// Ensure database is initialized before every /api request (safe for serverless cold starts)
app.use('/api', async (req, res, next) => {
  try {
    await ensureDatabaseReady();
  } catch (err) {
    console.error('Database initialization error:', err);
    res.status(500).json({
      error: 'Layanan database sedang tidak tersedia. Silakan coba beberapa saat lagi.',
    });
    return;
  }

  if (!canSyncAcrossInstances()) {
    next();
    return;
  }

  const subPath = req.path || '';
  if (subPath === '/sync/restore' || subPath === '/health') {
    next();
    return;
  }

  const currentRev = getDbRevision();
  const rawHeaderRev = req.headers['x-db-rev'];
  const clientRev =
    typeof rawHeaderRev === 'string' && /^\d+$/.test(rawHeaderRev.trim())
      ? Number(rawHeaderRev.trim())
      : 0;
  const rawHeaderTag = req.headers['x-db-tag'];
  const clientTag = typeof rawHeaderTag === 'string' ? rawHeaderTag.trim() : '';

  if (
    clientRev > currentRev ||
    (clientRev > 0 && clientRev === currentRev && clientTag && activeSyncTag !== clientTag)
  ) {
    res.status(409).json({
      code: 'DB_SYNC_REQUIRED',
      serverRev: currentRev,
      error: 'Sinkronisasi data server diperlukan.',
    });
    return;
  }

  const isMutatingRoute =
    req.method !== 'GET' &&
    req.method !== 'HEAD' &&
    subPath !== '/auth/login' &&
    subPath !== '/auth/staff-login';

  const originalJson = res.json.bind(res);
  res.json = ((body?: unknown) => {
    if (res.statusCode < 400 && body && typeof body === 'object' && !Array.isArray(body)) {
      let latestRev = getDbRevision();
      const shouldIncludeSnapshot =
        isMutatingRoute ||
        latestRev > clientRev ||
        (latestRev > 0 && Boolean(clientTag) && activeSyncTag !== clientTag);
      if (isMutatingRoute) {
        latestRev = bumpDbRevision();
      }
      if (shouldIncludeSnapshot && latestRev > 0) {
        const bytes = exportSqlJsDatabaseBytes();
        if (bytes) {
          const signed = signDbSnapshot(latestRev, bytes);
          activeSyncTag = signed.sig.slice(0, 16);
          (body as Record<string, unknown>).__sync = signed;
        }
      }
      res.setHeader('X-Db-Rev', String(latestRev));
      if (activeSyncTag) {
        res.setHeader('X-Db-Tag', activeSyncTag);
      }
    }
    return originalJson(body);
  }) as Response['json'];

  next();
});

// Helper: local YYYY-MM-DD for N days ago
function getDateStrOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function generateNextOrderNumber(entryDateStr?: string): string {
  const datePart = (entryDateStr ? entryDateStr.slice(0, 10) : getLocalTodayDate()).replace(/-/g, '');
  const prefix = `LND-${datePart}-`;
  const row = db
    .prepare(
      `SELECT order_number FROM orders WHERE order_number LIKE ? ORDER BY order_number DESC LIMIT 1`
    )
    .get(`${prefix}%`) as { order_number: string } | undefined;

  if (!row) {
    return `${prefix}001`;
  }
  const lastSeq = parseInt(row.order_number.slice(prefix.length), 10);
  const nextSeq = Number.isNaN(lastSeq) ? 1 : lastSeq + 1;
  return `${prefix}${String(nextSeq).padStart(3, '0')}`;
}

function generateNextCustomerCode(): string {
  const row = db
    .prepare(`SELECT customer_code FROM customers ORDER BY id DESC LIMIT 1`)
    .get() as { customer_code: string } | undefined;

  if (!row) return 'PLG-001';
  const match = row.customer_code.match(/PLG-(\d+)/);
  const nextNum = match ? parseInt(match[1], 10) + 1 : 1;
  return `PLG-${String(nextNum).padStart(3, '0')}`;
}

function resolvePeriodRange(
  period: string,
  startDate?: string,
  endDate?: string
): { start: string; end: string } {
  const today = getLocalTodayDate();
  if (period === 'custom' && startDate && endDate) {
    return { start: startDate.slice(0, 10), end: endDate.slice(0, 10) };
  }
  if (period === 'daily') {
    return { start: today, end: today };
  }
  if (period === 'weekly') {
    return { start: getDateStrOffset(-6), end: today };
  }
  if (period === 'yearly') {
    const yearStart = `${today.slice(0, 4)}-01-01`;
    return { start: yearStart, end: today };
  }
  const monthStart = `${today.slice(0, 7)}-01`;
  return { start: monthStart, end: today };
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Serverless cross-instance database state sync (HMAC-SHA256 verified)
app.post('/api/sync/restore', (req, res) => {
  if (!canSyncAcrossInstances()) {
    res.json({ synced: false, rev: getDbRevision() });
    return;
  }

  const decoded = verifyAndDecodeDbSnapshot(req.body);
  if (!decoded) {
    res.status(400).json({
      code: 'DB_SYNC_INVALID',
      error: 'Snapshot sinkronisasi tidak valid.',
    });
    return;
  }

  const currentRev = getDbRevision();
  if (
    decoded.rev > currentRev ||
    (decoded.rev === currentRev && activeSyncTag !== decoded.tag)
  ) {
    try {
      const nextRev = restoreSqlJsDatabaseBytes(decoded.bytes);
      activeSyncTag = decoded.tag;
      res.setHeader('X-Db-Rev', String(nextRev));
      res.setHeader('X-Db-Tag', activeSyncTag);
      res.json({ synced: true, rev: nextRev });
      return;
    } catch {
      res.status(400).json({
        code: 'DB_SYNC_INVALID',
        error: 'Data snapshot tidak dapat dipulihkan.',
      });
      return;
    }
  }

  res.setHeader('X-Db-Rev', String(currentRev));
  res.json({ synced: false, rev: currentRev });
});

// Simple in-memory rate limit for Kepala Toko login attempts
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 15;

function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(ip, { count: 0, resetAt: now + LOGIN_WINDOW_MS });
    return true;
  }
  return entry.count < MAX_LOGIN_ATTEMPTS;
}

function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailedLogin(ip: string): void {
  loginAttempts.delete(ip);
}

// Auth routes
app.get('/api/auth/status', (_req, res) => {
  const state = getAdminPasswordState();
  res.json({
    adminPasswordConfigured: state.configured,
    managedByEnv: state.source === 'env',
  });
});

// One-time first-run password claim for Kepala Toko (locked automatically once set or when ADMIN_PASSWORD env is set)
app.post('/api/auth/setup-admin', (req, res) => {
  const { password, confirmPassword } = req.body ?? {};
  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Kata sandi Kepala Toko minimal 6 karakter.' });
    return;
  }
  if (typeof confirmPassword === 'string' && confirmPassword !== password) {
    res.status(400).json({ error: 'Konfirmasi kata sandi tidak cocok.' });
    return;
  }

  const envPass = (process.env.ADMIN_PASSWORD || '').trim();
  if (envPass.length > 0) {
    res.status(409).json({
      error: 'Kata sandi Kepala Toko sudah dikonfigurasi melalui pengaturan server.',
    });
    return;
  }

  const claimTx = db.transaction(() => {
    const admin = db
      .prepare(
        `SELECT id, name, username, email, role, avatar_url, password_claimed
         FROM users WHERE role = 'kepala_toko' ORDER BY id ASC LIMIT 1`
      )
      .get() as
      | (Omit<DbUser, 'password_hash' | 'phone' | 'created_at'> & { password_claimed: number })
      | undefined;

    if (!admin) {
      return { status: 'missing' as const };
    }
    if (Number(admin.password_claimed) === 1) {
      return { status: 'already_claimed' as const };
    }

    const newHash = hashPassword(password);
    const info = db
      .prepare(
        `UPDATE users SET password_hash = ?, password_claimed = 1 WHERE id = ? AND password_claimed = 0`
      )
      .run(newHash, admin.id);

    if (info.changes === 0) {
      return { status: 'already_claimed' as const };
    }

    return {
      status: 'ok' as const,
      user: {
        id: Number(admin.id),
        name: admin.name,
        username: admin.username,
        email: admin.email,
        role: admin.role,
        avatar_url: admin.avatar_url,
      },
    };
  });

  const result = claimTx();
  if (result.status === 'missing') {
    res.status(404).json({ error: 'Akun Kepala Toko tidak ditemukan.' });
    return;
  }
  if (result.status === 'already_claimed') {
    res.status(409).json({
      error: 'Kata sandi Kepala Toko sudah pernah diatur. Silakan masuk menggunakan kata sandi Anda.',
    });
    return;
  }

  const token = signAuthToken(result.user);
  res.status(201).json({ token, user: result.user });
});

// Password-verified login (Kepala Toko)
app.post('/api/auth/login', (req, res) => {
  const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
  if (!checkLoginRateLimit(clientIp)) {
    res.status(429).json({
      error: 'Terlalu banyak percobaan masuk. Silakan coba lagi dalam beberapa menit.',
    });
    return;
  }

  const { identifier, password } = req.body ?? {};
  if (
    typeof identifier !== 'string' ||
    typeof password !== 'string' ||
    !identifier.trim() ||
    !password
  ) {
    res.status(400).json({ error: 'Nama pengguna/email dan kata sandi wajib diisi.' });
    return;
  }

  const normalized = identifier.trim().toLowerCase();
  const user = db
    .prepare(
      `SELECT id, name, username, email, password_hash, password_claimed, role, phone, avatar_url
       FROM users WHERE lower(username) = ? OR lower(email) = ? LIMIT 1`
    )
    .get(normalized, normalized) as DbUser | undefined;

  if (!user || user.role !== 'kepala_toko') {
    recordFailedLogin(clientIp);
    res.status(401).json({ error: 'Nama pengguna atau kata sandi Kepala Toko salah.' });
    return;
  }

  const envPass = (process.env.ADMIN_PASSWORD || '').trim();
  let isValid = false;
  if (envPass.length > 0) {
    isValid = verifyEnvSecret(password, envPass);
  } else {
    if (Number(user.password_claimed) !== 1 || !user.password_hash) {
      res.status(403).json({
        error: 'Kata sandi Kepala Toko belum dibuat. Silakan atur kata sandi terlebih dahulu.',
      });
      return;
    }
    isValid = verifyPassword(password, user.password_hash);
  }

  if (!isValid) {
    recordFailedLogin(clientIp);
    res.status(401).json({ error: 'Nama pengguna atau kata sandi Kepala Toko salah.' });
    return;
  }

  clearFailedLogin(clientIp);
  const userPayload = {
    id: Number(user.id),
    name: user.name,
    username: user.username,
    email: user.email,
    role: user.role,
    avatar_url: user.avatar_url,
  };
  const token = signAuthToken(userPayload);
  res.json({ token, user: userPayload });
});

// Direct passwordless login strictly limited to Tukang Gosok / Pegawai role
app.post('/api/auth/staff-login', (_req, res) => {
  const user = db
    .prepare(
      `SELECT id, name, username, email, role, phone, avatar_url
       FROM users WHERE role = 'pegawai' ORDER BY id ASC LIMIT 1`
    )
    .get() as Omit<DbUser, 'password_hash' | 'password_claimed' | 'created_at'> | undefined;

  if (!user) {
    res.status(404).json({ error: 'Akun pegawai tidak ditemukan.' });
    return;
  }

  const userPayload = {
    id: Number(user.id),
    name: user.name,
    username: user.username,
    email: user.email,
    role: 'pegawai' as const,
    avatar_url: user.avatar_url,
  };
  const token = signAuthToken(userPayload);
  res.json({ token, user: userPayload });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

// Notifications derived from live status history & active orders
app.get('/api/notifications', requireAuth, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT sh.id, sh.order_id, o.order_number,
              COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') as customer_name,
              sh.previous_status, sh.new_status, sh.changed_by_name, sh.notes, sh.changed_at
       FROM status_history sh
       JOIN orders o ON o.id = sh.order_id
       LEFT JOIN customers c ON c.id = o.customer_id
       ORDER BY sh.changed_at DESC, sh.id DESC
       LIMIT 12`
    )
    .all();

  res.json({ notifications: rows });
});

// Services list
app.get('/api/services', requireAuth, (_req, res) => {
  const services = db
    .prepare(
      `SELECT id, name, price_per_kg, estimated_hours, description FROM services WHERE is_active = 1 ORDER BY id ASC`
    )
    .all();
  res.json({ services });
});

// Dashboard stats
app.get('/api/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
  const today = getLocalTodayDate();
  const isKepalaToko = req.user?.role === 'kepala_toko';

  const todayOrdersCount = Number(
    (
      db
        .prepare(`SELECT COUNT(*) as count FROM orders WHERE substr(entry_date, 1, 10) = ?`)
        .get(today) as { count: number }
    ).count
  );

  const statusCountsRows = db
    .prepare(`SELECT status, COUNT(*) as count FROM orders GROUP BY status`)
    .all() as Array<{ status: OrderStatus; count: number }>;

  const statusCounts: Record<OrderStatus, number> = {
    Cuci: 0,
    Gosok: 0,
    Selesai: 0,
  };
  for (const row of statusCountsRows) {
    statusCounts[row.status] = Number(row.count);
  }

  const totalCustomers = Number(
    (db.prepare(`SELECT COUNT(*) as count FROM customers`).get() as { count: number }).count
  );

  const todayWeightKg = Number(
    (
      db
        .prepare(
          `SELECT COALESCE(SUM(weight_kg), 0) as total FROM orders WHERE substr(entry_date, 1, 10) = ?`
        )
        .get(today) as { total: number }
    ).total
  );

  let todayRevenue: number | null = null;
  if (isKepalaToko) {
    todayRevenue = Number(
      (
        db
          .prepare(
            `SELECT COALESCE(SUM(COALESCE(p.amount, o.total_amount)), 0) as total
             FROM orders o
             LEFT JOIN payments p ON p.order_id = o.id
             WHERE COALESCE(p.payment_status, 'Belum Lunas') = 'Lunas' AND substr(o.entry_date, 1, 10) = ?`
          )
          .get(today) as { total: number }
      ).total
    );
  }

  // 7-day trend chart
  const chartData: Array<{
    date: string;
    label: string;
    orders: number;
    weightKg: number;
    revenue?: number;
  }> = [];

  const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  for (let offset = -6; offset <= 0; offset++) {
    const dateStr = getDateStrOffset(offset);
    const d = new Date(`${dateStr}T00:00:00`);
    const label = `${dayNames[d.getDay()]} ${dateStr.slice(8, 10)}/${dateStr.slice(5, 7)}`;

    const dayOrderStats = db
      .prepare(
        `SELECT COUNT(*) as orders, COALESCE(SUM(weight_kg), 0) as weightKg
         FROM orders WHERE substr(entry_date, 1, 10) = ?`
      )
      .get(dateStr) as { orders: number; weightKg: number };

    if (isKepalaToko) {
      const revRow = db
        .prepare(
          `SELECT COALESCE(SUM(COALESCE(p.amount, o.total_amount)), 0) as revenue
           FROM orders o
           LEFT JOIN payments p ON p.order_id = o.id
           WHERE COALESCE(p.payment_status, 'Belum Lunas') = 'Lunas' AND substr(o.entry_date, 1, 10) = ?`
        )
        .get(dateStr) as { revenue: number };

      chartData.push({
        date: dateStr,
        label,
        orders: Number(dayOrderStats.orders),
        weightKg: Number(Number(dayOrderStats.weightKg).toFixed(1)),
        revenue: Number(revRow.revenue),
      });
    } else {
      chartData.push({
        date: dateStr,
        label,
        orders: Number(dayOrderStats.orders),
        weightKg: Number(Number(dayOrderStats.weightKg).toFixed(1)),
      });
    }
  }

  const recentOrders = db
    .prepare(
      `SELECT o.id, o.order_number, o.entry_date, o.estimated_finish_date,
              o.weight_kg, o.price_per_kg, o.total_amount, o.status, o.notes, o.updated_at,
              o.customer_id as customer_id,
              COALESCE(c.customer_code, NULLIF(o.customer_code_snapshot, ''), '-') as customer_code,
              COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') as customer_name,
              COALESCE(c.phone, NULLIF(o.customer_phone_snapshot, ''), '-') as customer_phone,
              s.id as service_id, s.name as service_name,
              p.payment_status, p.payment_method
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       JOIN services s ON s.id = o.service_id
       LEFT JOIN payments p ON p.order_id = o.id
       ORDER BY o.entry_date DESC, o.id DESC
       LIMIT 8`
    )
    .all();

  res.json({
    stats: {
      todayOrdersCount,
      washingCount: statusCounts.Cuci,
      ironingCount: statusCounts.Gosok,
      completedCount: statusCounts.Selesai,
      totalCustomers,
      todayWeightKg: Number(todayWeightKg.toFixed(1)),
      todayRevenue,
    },
    chartData,
    recentOrders,
  });
});

// Customers CRUD
app.get('/api/customers', requireAuth, (req, res) => {
  const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  let query = `
    SELECT c.id, c.customer_code, c.name, c.phone, c.address, c.created_at, c.updated_at,
           COUNT(o.id) as order_count,
           COALESCE(SUM(CASE WHEN o.status != 'Selesai' THEN 1 ELSE 0 END), 0) as active_order_count,
           COALESCE(SUM(o.total_amount), 0) as total_spent
    FROM customers c
    LEFT JOIN orders o ON o.customer_id = c.id
  `;
  const params: string[] = [];

  if (search) {
    query += ` WHERE lower(c.name) LIKE ? OR lower(c.phone) LIKE ? OR lower(c.customer_code) LIKE ?`;
    const term = `%${search.toLowerCase()}%`;
    params.push(term, term, term);
  }

  query += ` GROUP BY c.id ORDER BY c.id DESC`;
  const customers = db.prepare(query).all(...params);
  res.json({ customers });
});

app.post('/api/customers', requireAuth, requireRole('kepala_toko'), (req, res) => {
  const { name, phone, address } = req.body ?? {};
  if (
    typeof name !== 'string' || !name.trim() ||
    typeof phone !== 'string' || !phone.trim() ||
    typeof address !== 'string' || !address.trim()
  ) {
    res.status(400).json({ error: 'Nama, nomor telepon, dan alamat pelanggan wajib diisi.' });
    return;
  }

  const cleanPhone = phone.trim();
  const existing = db
    .prepare(`SELECT id FROM customers WHERE replace(replace(phone, '-', ''), ' ', '') = ? LIMIT 1`)
    .get(cleanPhone.replace(/[-\s]/g, '')) as { id: number } | undefined;

  if (existing) {
    res.status(409).json({ error: 'Nomor telepon pelanggan sudah terdaftar di sistem.' });
    return;
  }

  const customerCode = generateNextCustomerCode();
  const result = db
    .prepare(
      `INSERT INTO customers (customer_code, name, phone, address, created_at, updated_at)
       VALUES (?, ?, ?, ?, datetime('now', 'localtime'), datetime('now', 'localtime'))`
    )
    .run(customerCode, name.trim(), cleanPhone, address.trim());

  const created = db
    .prepare(
      `SELECT id, customer_code, name, phone, address, created_at, updated_at FROM customers WHERE id = ?`
    )
    .get(Number(result.lastInsertRowid));

  res.status(201).json({ customer: created, message: 'Data pelanggan berhasil ditambahkan.' });
});

app.put('/api/customers/:id', requireAuth, requireRole('kepala_toko'), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID pelanggan tidak valid.' });
    return;
  }

  const { name, phone, address } = req.body ?? {};
  if (
    typeof name !== 'string' || !name.trim() ||
    typeof phone !== 'string' || !phone.trim() ||
    typeof address !== 'string' || !address.trim()
  ) {
    res.status(400).json({ error: 'Nama, nomor telepon, dan alamat pelanggan wajib diisi.' });
    return;
  }

  const existing = db.prepare(`SELECT id FROM customers WHERE id = ?`).get(id);
  if (!existing) {
    res.status(404).json({ error: 'Data pelanggan tidak ditemukan.' });
    return;
  }

  const updateCustomerTx = db.transaction(() => {
    db.prepare(
      `UPDATE customers
       SET name = ?, phone = ?, address = ?, updated_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(name.trim(), phone.trim(), address.trim(), id);

    db.prepare(
      `UPDATE orders
       SET customer_name_snapshot = ?, customer_phone_snapshot = ?, customer_address_snapshot = ?
       WHERE customer_id = ?`
    ).run(name.trim(), phone.trim(), address.trim(), id);
  });
  updateCustomerTx();

  const updated = db
    .prepare(
      `SELECT id, customer_code, name, phone, address, created_at, updated_at FROM customers WHERE id = ?`
    )
    .get(id);

  res.json({ customer: updated, message: 'Data pelanggan berhasil diperbarui.' });
});

app.delete('/api/customers/:id', requireAuth, requireRole('kepala_toko'), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID pelanggan tidak valid.' });
    return;
  }

  const result = db.transaction(() => {
    const customer = db
      .prepare(`SELECT id, customer_code, name, phone, address FROM customers WHERE id = ?`)
      .get(id) as
      | { id: number; customer_code: string; name: string; phone: string; address: string }
      | undefined;

    if (!customer) {
      return { status: 404 as const, error: 'Data pelanggan tidak ditemukan.' };
    }

    const activeOrderCount = Number(
      (
        db
          .prepare(`SELECT COUNT(*) as count FROM orders WHERE customer_id = ? AND status != 'Selesai'`)
          .get(id) as { count: number }
      ).count
    );

    if (activeOrderCount > 0) {
      return {
        status: 409 as const,
        error: `Pelanggan tidak dapat dihapus karena masih memiliki ${activeOrderCount} pesanan yang belum selesai (Cuci/Gosok).`,
      };
    }

    const orderCountRow = db
      .prepare(`SELECT COUNT(*) as count FROM orders WHERE customer_id = ?`)
      .get(id) as { count: number };
    const deletedOrderCount = Number(orderCountRow.count);

    db.prepare(
      `DELETE FROM status_history WHERE order_id IN (SELECT id FROM orders WHERE customer_id = ?)`
    ).run(id);
    db.prepare(
      `DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE customer_id = ?)`
    ).run(id);
    db.prepare(`DELETE FROM orders WHERE customer_id = ?`).run(id);
    db.prepare(`DELETE FROM customers WHERE id = ?`).run(id);

    return { status: 200 as const, deletedOrderCount };
  })();

  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.json({
    message:
      result.deletedOrderCount > 0
        ? `Data pelanggan berhasil dihapus beserta ${result.deletedOrderCount} riwayat pesanan dan data laporan keuangannya.`
        : 'Data pelanggan berhasil dihapus.',
  });
});

// Orders routes
app.get('/api/orders/next-number', requireAuth, (req, res) => {
  const entryDate = typeof req.query.entryDate === 'string' ? req.query.entryDate : undefined;
  res.json({ orderNumber: generateNextOrderNumber(entryDate) });
});

app.get('/api/orders', requireAuth, (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
  const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';

  const conditions: string[] = [];
  const params: Array<string> = [];

  if (q) {
    conditions.push(
      `(lower(o.order_number) LIKE ? OR lower(COALESCE(c.name, o.customer_name_snapshot, '')) LIKE ? OR lower(COALESCE(c.phone, o.customer_phone_snapshot, '')) LIKE ?)`
    );
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  if (status && ['Cuci', 'Gosok', 'Selesai'].includes(status)) {
    conditions.push(`o.status = ?`);
    params.push(status);
  }
  if (dateFrom) {
    conditions.push(`substr(o.entry_date, 1, 10) >= ?`);
    params.push(dateFrom.slice(0, 10));
  }
  if (dateTo) {
    conditions.push(`substr(o.entry_date, 1, 10) <= ?`);
    params.push(dateTo.slice(0, 10));
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orders = db
    .prepare(
      `SELECT o.id, o.order_number, o.entry_date, o.estimated_finish_date,
              o.weight_kg, o.price_per_kg, o.total_amount, o.status, o.notes,
              o.created_at, o.updated_at,
              o.customer_id as customer_id,
              COALESCE(c.customer_code, NULLIF(o.customer_code_snapshot, ''), '-') as customer_code,
              COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') as customer_name,
              COALESCE(c.phone, NULLIF(o.customer_phone_snapshot, ''), '-') as customer_phone,
              COALESCE(c.address, NULLIF(o.customer_address_snapshot, ''), '-') as customer_address,
              s.id as service_id, s.name as service_name,
              p.payment_method, p.payment_status, p.paid_at
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       JOIN services s ON s.id = o.service_id
       LEFT JOIN payments p ON p.order_id = o.id
       ${whereClause}
       ORDER BY o.entry_date DESC, o.id DESC`
    )
    .all(...params);

  res.json({ orders });
});

app.get('/api/orders/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID pesanan tidak valid.' });
    return;
  }

  const order = db
    .prepare(
      `SELECT o.id, o.order_number, o.entry_date, o.estimated_finish_date,
              o.weight_kg, o.price_per_kg, o.total_amount, o.status, o.notes,
              o.created_at, o.updated_at,
              o.customer_id as customer_id,
              COALESCE(c.customer_code, NULLIF(o.customer_code_snapshot, ''), '-') as customer_code,
              COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') as customer_name,
              COALESCE(c.phone, NULLIF(o.customer_phone_snapshot, ''), '-') as customer_phone,
              COALESCE(c.address, NULLIF(o.customer_address_snapshot, ''), '-') as customer_address,
              s.id as service_id, s.name as service_name, s.estimated_hours,
              p.payment_method, p.payment_status, p.paid_at
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       JOIN services s ON s.id = o.service_id
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE o.id = ?`
    )
    .get(id);

  if (!order) {
    res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    return;
  }

  const history = db
    .prepare(
      `SELECT id, order_id, previous_status, new_status, changed_by_name, notes, changed_at
       FROM status_history WHERE order_id = ? ORDER BY changed_at ASC, id ASC`
    )
    .all(id);

  res.json({ order, history });
});

app.post('/api/orders', requireAuth, requireRole('kepala_toko'), (req: AuthenticatedRequest, res) => {
  const {
    customerId,
    customerName,
    customerPhone,
    customerAddress,
    serviceId,
    weightKg,
    pricePerKg,
    entryDate,
    estimatedFinishDate,
    notes,
    paymentMethod,
    paymentStatus,
  } = req.body ?? {};

  const parsedWeight = Number(weightKg);
  const parsedPrice = Number(pricePerKg);
  const parsedServiceId = Number(serviceId);

  if (!Number.isInteger(parsedServiceId) || parsedServiceId <= 0) {
    res.status(400).json({ error: 'Jenis layanan laundry wajib dipilih.' });
    return;
  }
  if (!Number.isFinite(parsedWeight) || parsedWeight <= 0 || parsedWeight > 500) {
    res.status(400).json({ error: 'Berat cucian harus berupa angka lebih dari 0 kg.' });
    return;
  }
  if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
    res.status(400).json({ error: 'Harga per kilogram harus lebih dari Rp 0.' });
    return;
  }
  if (
    typeof entryDate !== 'string' ||
    !entryDate.trim() ||
    typeof estimatedFinishDate !== 'string' ||
    !estimatedFinishDate.trim()
  ) {
    res.status(400).json({ error: 'Tanggal masuk dan tanggal estimasi selesai wajib diisi.' });
    return;
  }

  const service = db.prepare(`SELECT id, name FROM services WHERE id = ?`).get(parsedServiceId) as
    | { id: number; name: string }
    | undefined;
  if (!service) {
    res.status(404).json({ error: 'Jenis layanan tidak ditemukan.' });
    return;
  }

  const normalizedMethod = ['Tunai', 'QRIS', 'Transfer Bank'].includes(paymentMethod)
    ? paymentMethod
    : 'Tunai';
  const normalizedPayStatus: PaymentStatus =
    paymentStatus === 'Belum Lunas' ? 'Belum Lunas' : 'Lunas';

  const createTx = db.transaction(() => {
    let resolvedCustomerId = Number(customerId);
    let resolvedCustomerSnapshot: {
      customer_code: string;
      name: string;
      phone: string;
      address: string;
    };

    if (!Number.isInteger(resolvedCustomerId) || resolvedCustomerId <= 0) {
      if (
        typeof customerName !== 'string' ||
        !customerName.trim() ||
        typeof customerPhone !== 'string' ||
        !customerPhone.trim()
      ) {
        throw new Error('VALIDATION:Nama dan nomor telepon pelanggan wajib diisi.');
      }
      const cleanPhone = customerPhone.trim();
      const existingCust = db
        .prepare(
          `SELECT id, customer_code, name, phone, address FROM customers
           WHERE replace(replace(phone, '-', ''), ' ', '') = ? LIMIT 1`
        )
        .get(cleanPhone.replace(/[-\s]/g, '')) as
        | { id: number; customer_code: string; name: string; phone: string; address: string }
        | undefined;

      if (existingCust) {
        resolvedCustomerId = Number(existingCust.id);
        resolvedCustomerSnapshot = {
          customer_code: existingCust.customer_code,
          name: existingCust.name,
          phone: existingCust.phone,
          address: existingCust.address,
        };
      } else {
        const custCode = generateNextCustomerCode();
        const cleanName = customerName.trim();
        const cleanAddr = (customerAddress || '-').trim();
        const custRes = db
          .prepare(
            `INSERT INTO customers (customer_code, name, phone, address, created_at, updated_at)
             VALUES (?, ?, ?, ?, datetime('now', 'localtime'), datetime('now', 'localtime'))`
          )
          .run(custCode, cleanName, cleanPhone, cleanAddr);
        resolvedCustomerId = Number(custRes.lastInsertRowid);
        resolvedCustomerSnapshot = {
          customer_code: custCode,
          name: cleanName,
          phone: cleanPhone,
          address: cleanAddr,
        };
      }
    } else {
      const custExists = db
        .prepare(`SELECT id, customer_code, name, phone, address FROM customers WHERE id = ?`)
        .get(resolvedCustomerId) as
        | { id: number; customer_code: string; name: string; phone: string; address: string }
        | undefined;
      if (!custExists) {
        throw new Error('VALIDATION:Data pelanggan yang dipilih tidak ditemukan.');
      }
      resolvedCustomerSnapshot = {
        customer_code: custExists.customer_code,
        name: custExists.name,
        phone: custExists.phone,
        address: custExists.address,
      };
    }

    const orderNumber = generateNextOrderNumber(entryDate);
    const totalAmount = Math.round(parsedWeight * parsedPrice);
    const cleanEntryDate = entryDate.includes('T')
      ? entryDate.replace('T', ' ').slice(0, 16) + ':00'
      : entryDate.length === 10
        ? `${entryDate} 09:00:00`
        : entryDate;
    const cleanEstDate = estimatedFinishDate.includes('T')
      ? estimatedFinishDate.replace('T', ' ').slice(0, 16) + ':00'
      : estimatedFinishDate.length === 10
        ? `${estimatedFinishDate} 17:00:00`
        : estimatedFinishDate;

    const orderRes = db
      .prepare(
        `INSERT INTO orders (
          order_number, customer_id,
          customer_code_snapshot, customer_name_snapshot,
          customer_phone_snapshot, customer_address_snapshot,
          service_id, created_by,
          entry_date, estimated_finish_date, weight_kg, price_per_kg,
          total_amount, status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Cuci', ?, datetime('now', 'localtime'), datetime('now', 'localtime'))`
      )
      .run(
        orderNumber,
        resolvedCustomerId,
        resolvedCustomerSnapshot.customer_code,
        resolvedCustomerSnapshot.name,
        resolvedCustomerSnapshot.phone,
        resolvedCustomerSnapshot.address,
        parsedServiceId,
        req.user?.id ?? null,
        cleanEntryDate,
        cleanEstDate,
        parsedWeight,
        Math.round(parsedPrice),
        totalAmount,
        typeof notes === 'string' ? notes.trim() : ''
      );

    const newOrderId = Number(orderRes.lastInsertRowid);

    db.prepare(
      `INSERT INTO payments (order_id, amount, payment_method, payment_status, paid_at, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      newOrderId,
      totalAmount,
      normalizedMethod,
      normalizedPayStatus,
      normalizedPayStatus === 'Lunas' ? cleanEntryDate : null,
      req.user?.id ?? null
    );

    db.prepare(
      `INSERT INTO status_history (order_id, previous_status, new_status, changed_by, changed_by_name, notes, changed_at)
       VALUES (?, NULL, 'Cuci', ?, ?, ?, datetime('now', 'localtime'))`
    ).run(
      newOrderId,
      req.user?.id ?? null,
      req.user?.name || 'Kepala Toko',
      'Pesanan baru dicatat dan masuk antrean cuci'
    );

    return newOrderId;
  });

  try {
    const newOrderId = createTx();
    const createdOrder = db
      .prepare(
        `SELECT o.*,
                COALESCE(c.customer_code, NULLIF(o.customer_code_snapshot, ''), '-') as customer_code,
                COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') as customer_name,
                COALESCE(c.phone, NULLIF(o.customer_phone_snapshot, ''), '-') as customer_phone,
                s.name as service_name, p.payment_method, p.payment_status
         FROM orders o
         LEFT JOIN customers c ON c.id = o.customer_id
         JOIN services s ON s.id = o.service_id
         LEFT JOIN payments p ON p.order_id = o.id
         WHERE o.id = ?`
      )
      .get(newOrderId);

    res.status(201).json({
      order: createdOrder,
      message: 'Pesanan laundry berhasil dibuat dan disimpan ke database.',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal menyimpan pesanan.';
    if (msg.startsWith('VALIDATION:')) {
      res.status(400).json({ error: msg.slice('VALIDATION:'.length) });
      return;
    }
    res.status(500).json({ error: 'Terjadi kesalahan saat menyimpan pesanan.' });
  }
});

app.put('/api/orders/:id', requireAuth, requireRole('kepala_toko'), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID pesanan tidak valid.' });
    return;
  }

  const existing = db.prepare(`SELECT id, entry_date FROM orders WHERE id = ?`).get(id) as
    | { id: number; entry_date: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    return;
  }

  const {
    serviceId,
    weightKg,
    pricePerKg,
    estimatedFinishDate,
    notes,
    paymentMethod,
    paymentStatus,
  } = req.body ?? {};

  const parsedWeight = Number(weightKg);
  const parsedPrice = Number(pricePerKg);
  const parsedServiceId = Number(serviceId);

  if (!Number.isInteger(parsedServiceId) || parsedServiceId <= 0) {
    res.status(400).json({ error: 'Jenis layanan tidak valid.' });
    return;
  }
  if (!Number.isFinite(parsedWeight) || parsedWeight <= 0) {
    res.status(400).json({ error: 'Berat cucian harus lebih dari 0 kg.' });
    return;
  }
  if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
    res.status(400).json({ error: 'Harga per kilogram harus lebih dari Rp 0.' });
    return;
  }

  const totalAmount = Math.round(parsedWeight * parsedPrice);
  const normalizedMethod = ['Tunai', 'QRIS', 'Transfer Bank'].includes(paymentMethod)
    ? paymentMethod
    : 'Tunai';
  const normalizedPayStatus: PaymentStatus =
    paymentStatus === 'Belum Lunas' ? 'Belum Lunas' : 'Lunas';

  const cleanEstDate =
    typeof estimatedFinishDate === 'string' && estimatedFinishDate.trim()
      ? estimatedFinishDate.includes('T')
        ? estimatedFinishDate.replace('T', ' ').slice(0, 16) + ':00'
        : estimatedFinishDate.length === 10
          ? `${estimatedFinishDate} 17:00:00`
          : estimatedFinishDate
      : existing.entry_date;

  const updateTx = db.transaction(() => {
    db.prepare(
      `UPDATE orders
       SET service_id = ?, weight_kg = ?, price_per_kg = ?, total_amount = ?,
           estimated_finish_date = ?, notes = ?, updated_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(
      parsedServiceId,
      parsedWeight,
      Math.round(parsedPrice),
      totalAmount,
      cleanEstDate,
      typeof notes === 'string' ? notes.trim() : '',
      id
    );

    db.prepare(
      `UPDATE payments
       SET amount = ?, payment_method = ?, payment_status = ?,
           paid_at = CASE WHEN ? = 'Lunas' THEN COALESCE(paid_at, datetime('now', 'localtime')) ELSE NULL END
       WHERE order_id = ?`
    ).run(totalAmount, normalizedMethod, normalizedPayStatus, normalizedPayStatus, id);
  });

  updateTx();

  const updated = db
    .prepare(
      `SELECT o.*,
              COALESCE(c.customer_code, NULLIF(o.customer_code_snapshot, ''), '-') as customer_code,
              COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') as customer_name,
              COALESCE(c.phone, NULLIF(o.customer_phone_snapshot, ''), '-') as customer_phone,
              s.name as service_name, p.payment_method, p.payment_status
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       JOIN services s ON s.id = o.service_id
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE o.id = ?`
    )
    .get(id);

  res.json({ order: updated, message: 'Informasi pesanan berhasil diperbarui.' });
});

app.delete('/api/orders/:id', requireAuth, requireRole('kepala_toko'), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID pesanan tidak valid.' });
    return;
  }

  const result = db.transaction(() => {
    const existing = db
      .prepare(`SELECT id, order_number FROM orders WHERE id = ?`)
      .get(id) as { id: number; order_number: string } | undefined;

    if (!existing) {
      return { status: 404 as const, error: 'Pesanan tidak ditemukan.' };
    }

    db.prepare(`DELETE FROM status_history WHERE order_id = ?`).run(id);
    db.prepare(`DELETE FROM payments WHERE order_id = ?`).run(id);
    db.prepare(`DELETE FROM orders WHERE id = ?`).run(id);

    return { status: 200 as const, orderNumber: existing.order_number };
  })();

  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.json({
    message: `Pesanan ${result.orderNumber} beserta riwayat dan data keuangannya berhasil dihapus.`,
  });
});

app.patch('/api/orders/:id/status', requireAuth, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID pesanan tidak valid.' });
    return;
  }

  const { status, notes } = req.body ?? {};
  if (!['Cuci', 'Gosok', 'Selesai'].includes(status)) {
    res.status(400).json({ error: 'Status pengerjaan harus berupa Cuci, Gosok, atau Selesai.' });
    return;
  }

  const existing = db.prepare(`SELECT id, status, order_number FROM orders WHERE id = ?`).get(id) as
    | { id: number; status: OrderStatus; order_number: string }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    return;
  }

  const defaultNoteMap: Record<OrderStatus, string> = {
    Cuci: 'Pesanan masuk proses pencucian',
    Gosok: 'Cucian sedang dalam tahap setrika uap',
    Selesai: 'Pakaian selesai dirapikan dan siap diambil',
  };

  const statusNote =
    typeof notes === 'string' && notes.trim() ? notes.trim() : defaultNoteMap[status as OrderStatus];

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE orders SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
    ).run(status, id);

    db.prepare(
      `INSERT INTO status_history (order_id, previous_status, new_status, changed_by, changed_by_name, notes, changed_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`
    ).run(
      id,
      existing.status,
      status,
      req.user?.id ?? null,
      req.user?.name || 'Petugas Laundry',
      statusNote
    );
  });

  tx();

  const updated = db
    .prepare(
      `SELECT o.*,
              COALESCE(c.customer_code, NULLIF(o.customer_code_snapshot, ''), '-') as customer_code,
              COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') as customer_name,
              COALESCE(c.phone, NULLIF(o.customer_phone_snapshot, ''), '-') as customer_phone,
              s.name as service_name, p.payment_method, p.payment_status
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       JOIN services s ON s.id = o.service_id
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE o.id = ?`
    )
    .get(id);

  res.json({
    order: updated,
    message: `Status pesanan ${existing.order_number} diperbarui menjadi ${status}.`,
  });
});

// Operational Reports (Kepala Toko)
app.get('/api/reports/operational', requireAuth, requireRole('kepala_toko'), (req, res) => {
  const period = typeof req.query.period === 'string' ? req.query.period : 'monthly';
  const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
  const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

  const { start, end } = resolvePeriodRange(period, startDate, endDate);

  const orders = db
    .prepare(
      `SELECT o.id, o.order_number, o.entry_date, o.estimated_finish_date,
              o.weight_kg, o.price_per_kg, o.total_amount, o.status,
              COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') as customer_name,
              COALESCE(c.phone, NULLIF(o.customer_phone_snapshot, ''), '-') as customer_phone,
              s.name as service_name,
              p.payment_status, p.payment_method
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       JOIN services s ON s.id = o.service_id
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE substr(o.entry_date, 1, 10) BETWEEN ? AND ?
       ORDER BY o.entry_date DESC, o.id DESC`
    )
    .all(start, end) as Array<{
    id: number;
    order_number: string;
    entry_date: string;
    estimated_finish_date: string;
    weight_kg: number;
    price_per_kg: number;
    total_amount: number;
    status: OrderStatus;
    customer_name: string;
    customer_phone: string;
    service_name: string;
    payment_status: PaymentStatus;
    payment_method: string;
  }>;

  const totalOrders = orders.length;
  const completedOrders = orders.filter((o) => o.status === 'Selesai').length;
  const inProgressOrders = orders.filter((o) => o.status !== 'Selesai').length;
  const washingOrders = orders.filter((o) => o.status === 'Cuci').length;
  const ironingOrders = orders.filter((o) => o.status === 'Gosok').length;
  const totalWeightKg = Number(
    orders.reduce((sum, o) => sum + Number(o.weight_kg), 0).toFixed(1)
  );

  const dailyMap = new Map<string, { date: string; total: number; selesai: number; proses: number }>();
  for (const o of [...orders].reverse()) {
    const d = o.entry_date.slice(0, 10);
    const curr = dailyMap.get(d) || { date: d, total: 0, selesai: 0, proses: 0 };
    curr.total += 1;
    if (o.status === 'Selesai') curr.selesai += 1;
    else curr.proses += 1;
    dailyMap.set(d, curr);
  }

  res.json({
    range: { start, end },
    summary: {
      totalOrders,
      completedOrders,
      inProgressOrders,
      washingOrders,
      ironingOrders,
      totalWeightKg,
    },
    chartData: Array.from(dailyMap.values()),
    orders,
  });
});

// Financial Reports & Expenses (Kepala Toko ONLY)
app.get('/api/reports/financial', requireAuth, requireRole('kepala_toko'), (req, res) => {
  const period = typeof req.query.period === 'string' ? req.query.period : 'monthly';
  const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
  const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

  const { start, end } = resolvePeriodRange(period, startDate, endDate);

  const incomes = db
    .prepare(
      `SELECT o.id, o.order_number, o.entry_date as transaction_date,
              COALESCE(c.name, NULLIF(o.customer_name_snapshot, ''), 'Pelanggan Dihapus') as customer_name,
              s.name as service_name,
              COALESCE(p.amount, o.total_amount) as amount,
              COALESCE(p.payment_method, 'Tunai') as payment_method,
              COALESCE(p.payment_status, 'Belum Lunas') as payment_status
       FROM orders o
       LEFT JOIN payments p ON p.order_id = o.id
       LEFT JOIN customers c ON c.id = o.customer_id
       JOIN services s ON s.id = o.service_id
       WHERE substr(o.entry_date, 1, 10) BETWEEN ? AND ?
       ORDER BY o.entry_date DESC, o.id DESC`
    )
    .all(start, end) as Array<{
    id: number;
    order_number: string;
    transaction_date: string;
    customer_name: string;
    service_name: string;
    amount: number;
    payment_method: string;
    payment_status: PaymentStatus;
  }>;

  const expenses = db
    .prepare(
      `SELECT e.id, e.title, e.category, e.amount, e.expense_date, e.notes,
              u.name as recorded_by_name
       FROM expenses e
       LEFT JOIN users u ON u.id = e.recorded_by
       WHERE e.expense_date BETWEEN ? AND ?
       ORDER BY e.expense_date DESC, e.id DESC`
    )
    .all(start, end) as Array<{
    id: number;
    title: string;
    category: string;
    amount: number;
    expense_date: string;
    notes: string;
    recorded_by_name: string;
  }>;

  const paidIncomes = incomes.filter((i) => i.payment_status === 'Lunas');
  const totalRevenue = paidIncomes.reduce((sum, i) => sum + Number(i.amount), 0);
  const pendingReceivables = incomes
    .filter((i) => i.payment_status === 'Belum Lunas')
    .reduce((sum, i) => sum + Number(i.amount), 0);
  const totalExpenses = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
  const netProfit = totalRevenue - totalExpenses;

  const groupKey = (dateStr: string) => (period === 'yearly' ? dateStr.slice(0, 7) : dateStr.slice(0, 10));
  const chartMap = new Map<string, { label: string; pendapatan: number; pengeluaran: number }>();

  for (const inc of paidIncomes) {
    const key = groupKey(inc.transaction_date);
    const curr = chartMap.get(key) || { label: key, pendapatan: 0, pengeluaran: 0 };
    curr.pendapatan += Number(inc.amount);
    chartMap.set(key, curr);
  }
  for (const exp of expenses) {
    const key = groupKey(exp.expense_date);
    const curr = chartMap.get(key) || { label: key, pendapatan: 0, pengeluaran: 0 };
    curr.pengeluaran += Number(exp.amount);
    chartMap.set(key, curr);
  }

  const chartData = Array.from(chartMap.values()).sort((a, b) => a.label.localeCompare(b.label));

  res.json({
    range: { start, end },
    summary: {
      totalRevenue,
      totalExpenses,
      netProfit,
      pendingReceivables,
      paidTransactionCount: paidIncomes.length,
      expenseCount: expenses.length,
    },
    chartData,
    incomes,
    expenses,
  });
});

app.post('/api/expenses', requireAuth, requireRole('kepala_toko'), (req: AuthenticatedRequest, res) => {
  const { title, category, amount, expenseDate, notes } = req.body ?? {};
  const parsedAmount = Number(amount);

  if (typeof title !== 'string' || !title.trim()) {
    res.status(400).json({ error: 'Judul pengeluaran wajib diisi.' });
    return;
  }
  if (typeof category !== 'string' || !category.trim()) {
    res.status(400).json({ error: 'Kategori pengeluaran wajib dipilih.' });
    return;
  }
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    res.status(400).json({ error: 'Nominal pengeluaran harus lebih dari Rp 0.' });
    return;
  }
  if (typeof expenseDate !== 'string' || !expenseDate.trim()) {
    res.status(400).json({ error: 'Tanggal pengeluaran wajib diisi.' });
    return;
  }

  const result = db
    .prepare(
      `INSERT INTO expenses (title, category, amount, expense_date, notes, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      title.trim(),
      category.trim(),
      Math.round(parsedAmount),
      expenseDate.slice(0, 10),
      typeof notes === 'string' ? notes.trim() : '',
      req.user?.id ?? null
    );

  const created = db
    .prepare(`SELECT * FROM expenses WHERE id = ?`)
    .get(Number(result.lastInsertRowid));
  res.status(201).json({ expense: created, message: 'Pengeluaran berhasil dicatat.' });
});

app.delete('/api/expenses/:id', requireAuth, requireRole('kepala_toko'), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID pengeluaran tidak valid.' });
    return;
  }

  const info = db.prepare(`DELETE FROM expenses WHERE id = ?`).run(id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Data pengeluaran tidak ditemukan.' });
    return;
  }

  res.json({ message: 'Data pengeluaran berhasil dihapus.' });
});

// JSON fallback for unknown /api routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
});

// Centralized JSON error handler (avoids leaking internal stack traces)
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled API error:', err);
  if (res.headersSent) return;
  res.status(500).json({ error: 'Terjadi kesalahan internal pada server.' });
});

export default app;
