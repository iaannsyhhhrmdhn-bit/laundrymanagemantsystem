import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export type UserRole = 'kepala_toko' | 'pegawai';
export type OrderStatus = 'Cuci' | 'Gosok' | 'Selesai' | 'Dibatalkan';
export type CancelRequestStatus = 'None' | 'Pending' | 'Approved' | 'Rejected';
export type ServiceUnitType = 'kg' | 'pcs' | 'pasang';
export type PaymentStatus = 'Lunas' | 'Belum Lunas';

export interface DbUser {
  id: number;
  name: string;
  username: string;
  email: string;
  password_hash: string;
  password_claimed: number;
  role: UserRole;
  phone: string;
  avatar_url: string;
  created_at: string;
}

export interface RunResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

export interface SyncStatement {
  get: (...params: unknown[]) => unknown;
  all: (...params: unknown[]) => unknown[];
  run: (...params: unknown[]) => RunResult;
}

export interface SyncDatabase {
  prepare: (sql: string) => SyncStatement;
  exec: (sql: string) => void;
  pragma: (pragmaSql: string) => void;
  transaction: <T>(fn: () => T) => () => T;
}

interface SqlJsStatement {
  bind: (params?: unknown[]) => boolean;
  step: () => boolean;
  getAsObject: () => Record<string, unknown>;
  run: (params?: unknown[]) => void;
  free: () => boolean;
}

interface SqlJsDatabase {
  prepare: (sql: string) => SqlJsStatement;
  run: (sql: string, params?: unknown[]) => SqlJsDatabase;
  exec: (sql: string) => Array<{ columns: string[]; values: unknown[][] }>;
  getRowsModified: () => number;
  export: () => Uint8Array;
}

interface SqlJsModule {
  Database: new (data?: ArrayLike<number> | Buffer) => SqlJsDatabase;
}

const isServerlessRuntime = Boolean(
  process.env.VERCEL ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.NOW_REGION
);

function resolveDatabasePath(): string {
  if (isServerlessRuntime) {
    const tmpDir = '/tmp/laundry-data';
    try {
      if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
      }
    } catch {
      // Fallback to in-memory if /tmp cannot be created
    }
    return path.join(tmpDir, 'laundry.db');
  }

  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return path.join(dataDir, 'laundry.db');
}

function normalizeSqlParams(params: unknown[]): unknown[] {
  return params.map((value) => {
    if (value === undefined) return null;
    if (typeof value === 'bigint') return Number(value);
    if (typeof value === 'boolean') return value ? 1 : 0;
    return value;
  });
}

function createSqlJsAdapter(
  rawDb: SqlJsDatabase,
  dbPath: string
): {
  adapter: SyncDatabase;
  getRawDb: () => SqlJsDatabase;
  setRawDb: (nextDb: SqlJsDatabase) => void;
  persistNow: () => void;
} {
  let txDepth = 0;
  let currentRawDb = rawDb;

  const persistToDisk = () => {
    if (txDepth > 0) return;
    try {
      const dir = path.dirname(dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const data = currentRawDb.export();
      fs.writeFileSync(dbPath, Buffer.from(data));
    } catch {
      // Ignore write failures on strictly read-only environments; keep in-memory state active
    }
  };

  const adapter: SyncDatabase = {
    prepare(sql: string): SyncStatement {
      return {
        get(...params: unknown[]): unknown {
          const stmt = currentRawDb.prepare(sql);
          try {
            const bound = normalizeSqlParams(params);
            if (bound.length > 0) {
              stmt.bind(bound);
            }
            if (!stmt.step()) {
              return undefined;
            }
            return stmt.getAsObject();
          } finally {
            stmt.free();
          }
        },
        all(...params: unknown[]): unknown[] {
          const stmt = currentRawDb.prepare(sql);
          try {
            const bound = normalizeSqlParams(params);
            if (bound.length > 0) {
              stmt.bind(bound);
            }
            const rows: unknown[] = [];
            while (stmt.step()) {
              rows.push(stmt.getAsObject());
            }
            return rows;
          } finally {
            stmt.free();
          }
        },
        run(...params: unknown[]): RunResult {
          const stmt = currentRawDb.prepare(sql);
          try {
            const bound = normalizeSqlParams(params);
            if (bound.length > 0) {
              stmt.run(bound);
            } else {
              stmt.run();
            }
          } finally {
            stmt.free();
          }
          const changes = currentRawDb.getRowsModified();
          const idRes = currentRawDb.exec('SELECT last_insert_rowid() AS id');
          const lastInsertRowid =
            idRes.length > 0 && idRes[0].values.length > 0
              ? Number(idRes[0].values[0][0])
              : 0;
          persistToDisk();
          return { changes, lastInsertRowid };
        },
      };
    },
    exec(sql: string): void {
      currentRawDb.exec(sql);
      persistToDisk();
    },
    pragma(pragmaSql: string): void {
      const trimmed = pragmaSql.trim();
      if (/^journal_mode\s*=/i.test(trimmed)) {
        // WAL mode is not needed for in-memory/exported sql.js databases
        return;
      }
      currentRawDb.exec(`PRAGMA ${trimmed};`);
    },
    transaction<T>(fn: () => T): () => T {
      return () => {
        const isOuter = txDepth === 0;
        if (isOuter) {
          currentRawDb.exec('BEGIN IMMEDIATE;');
        }
        txDepth += 1;
        try {
          const result = fn();
          txDepth -= 1;
          if (isOuter) {
            currentRawDb.exec('COMMIT;');
            persistToDisk();
          }
          return result;
        } catch (err) {
          txDepth -= 1;
          if (isOuter) {
            try {
              currentRawDb.exec('ROLLBACK;');
            } catch {
              // Ignore rollback error if transaction already aborted
            }
          }
          throw err;
        }
      };
    },
  };

  return {
    adapter,
    getRawDb: () => currentRawDb,
    setRawDb: (nextDb: SqlJsDatabase) => {
      currentRawDb = nextDb;
      txDepth = 0;
      persistToDisk();
    },
    persistNow: persistToDisk,
  };
}

let activeDb: SyncDatabase | null = null;
let initPromise: Promise<void> | null = null;
let schemaInitialized = false;
let activeDriver: 'better-sqlite3' | 'sql.js' = 'sql.js';
let sqlJsHandle: {
  SQL: SqlJsModule;
  getRawDb: () => SqlJsDatabase;
  setRawDb: (nextDb: SqlJsDatabase) => void;
  persistNow: () => void;
} | null = null;

export function getActiveDbDriver(): 'better-sqlite3' | 'sql.js' {
  return activeDriver;
}

export function isEphemeralStorage(): boolean {
  return isServerlessRuntime;
}

export function isDatabaseReady(): boolean {
  return Boolean(activeDb && schemaInitialized);
}

export function getDbRevision(): number {
  if (!activeDb || !schemaInitialized) return 0;
  try {
    const row = activeDb.prepare('PRAGMA user_version').get() as
      | { user_version?: number }
      | undefined;
    return Number(row?.user_version ?? 0) || 0;
  } catch {
    return 0;
  }
}

export function bumpDbRevision(): number {
  if (!activeDb || !schemaInitialized) return 0;
  const next = getDbRevision() + 1;
  activeDb.pragma(`user_version = ${next}`);
  sqlJsHandle?.persistNow();
  return next;
}

export function exportSqlJsDatabaseBytes(): Uint8Array | null {
  if (!sqlJsHandle || activeDriver !== 'sql.js') return null;
  return sqlJsHandle.getRawDb().export();
}

export function restoreSqlJsDatabaseBytes(bytes: Uint8Array): number {
  if (!sqlJsHandle || activeDriver !== 'sql.js') {
    throw new Error('Restore snapshot hanya didukung pada mode sql.js serverless.');
  }
  const candidate = new sqlJsHandle.SQL.Database(bytes);
  try {
    // Validate SQLite integrity before swapping active handle
    candidate.exec('SELECT count(*) FROM sqlite_master;');
    candidate.exec('SELECT count(*) FROM customers;');
    candidate.exec('SELECT count(*) FROM orders;');
    candidate.exec('PRAGMA foreign_keys = ON;');
  } catch (err) {
    throw new Error('Data sinkronisasi database tidak valid.');
  }
  sqlJsHandle.setRawDb(candidate);
  schemaInitialized = true;
  return getDbRevision();
}

export function getClaimedAdminPasswordHash(): string | null {
  if (!activeDb || !schemaInitialized) {
    return null;
  }
  try {
    const row = activeDb
      .prepare(
        `SELECT password_hash, password_claimed FROM users WHERE role = 'kepala_toko' ORDER BY id ASC LIMIT 1`
      )
      .get() as { password_hash?: string; password_claimed?: number } | undefined;

    if (
      row &&
      Number(row.password_claimed) === 1 &&
      typeof row.password_hash === 'string' &&
      row.password_hash.includes(':')
    ) {
      return row.password_hash;
    }
    return null;
  } catch {
    return null;
  }
}

export const db: SyncDatabase = new Proxy({} as SyncDatabase, {
  get(_target, prop: keyof SyncDatabase) {
    if (!activeDb) {
      throw new Error('Database belum diinisialisasi. Panggil ensureDatabaseReady() terlebih dahulu.');
    }
    const value = activeDb[prop];
    return typeof value === 'function' ? value.bind(activeDb) : value;
  },
});

export async function ensureDatabaseReady(): Promise<void> {
  if (activeDb && schemaInitialized) {
    return;
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    const dbPath = resolveDatabasePath();

    if (!isServerlessRuntime) {
      try {
        const require = createRequire(import.meta.url);
        const nativePkg = ['better', 'sqlite3'].join('-');
        const BetterSqlite3 = require(nativePkg) as new (
          filename: string
        ) => SyncDatabase;
        const nativeDb = new BetterSqlite3(dbPath);
        nativeDb.pragma('journal_mode = WAL');
        nativeDb.pragma('foreign_keys = ON');
        activeDb = nativeDb;
        activeDriver = 'better-sqlite3';
      } catch (err) {
        console.warn(
          'Native better-sqlite3 tidak tersedia, beralih otomatis ke sql.js:',
          err instanceof Error ? err.message : String(err)
        );
      }
    }

    if (!activeDb) {
      // Single-file embedded WebAssembly build: no native bindings or external .wasm file needed
      let initSqlJs: (() => Promise<SqlJsModule>) | undefined;
      try {
        // @ts-expect-error -- sql.js inline wasm build does not ship dedicated TS declarations
        const sqlMod = await import('sql.js/dist/sql-wasm-inline.js');
        const candidate = sqlMod?.default?.default ?? sqlMod?.default ?? sqlMod;
        if (typeof candidate === 'function') {
          initSqlJs = candidate as () => Promise<SqlJsModule>;
        }
      } catch {
        // Fall through to createRequire loader
      }

      if (!initSqlJs) {
        const require = createRequire(import.meta.url);
        const sqlMod = require('sql.js/dist/sql-wasm-inline.js');
        const candidate = sqlMod?.default ?? sqlMod;
        if (typeof candidate !== 'function') {
          throw new Error('Gagal memuat modul sql.js inline WebAssembly.');
        }
        initSqlJs = candidate as () => Promise<SqlJsModule>;
      }

      const SQL = await initSqlJs();

      let existingBytes: Buffer | undefined;
      try {
        if (fs.existsSync(dbPath)) {
          existingBytes = fs.readFileSync(dbPath);
        }
      } catch {
        existingBytes = undefined;
      }

      const rawDb =
        existingBytes && existingBytes.length > 0
          ? new SQL.Database(existingBytes)
          : new SQL.Database();
      const adapterController = createSqlJsAdapter(rawDb, dbPath);
      adapterController.adapter.pragma('foreign_keys = ON');
      sqlJsHandle = {
        SQL,
        getRawDb: adapterController.getRawDb,
        setRawDb: adapterController.setRawDb,
        persistNow: adapterController.persistNow,
      };
      activeDb = adapterController.adapter;
      activeDriver = 'sql.js';
    }

    if (!schemaInitialized) {
      initializeDatabase();
      schemaInitialized = true;
    }
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function verifyEnvSecret(input: string, secret: string): boolean {
  const inputDigest = crypto.createHash('sha256').update(input, 'utf8').digest();
  const secretDigest = crypto.createHash('sha256').update(secret, 'utf8').digest();
  return crypto.timingSafeEqual(inputDigest, secretDigest);
}

export function getAdminPasswordState(): { configured: boolean; source: 'env' | 'db' | 'none' } {
  const envPass = (process.env.ADMIN_PASSWORD || '').trim();
  if (envPass.length > 0) {
    return { configured: true, source: 'env' };
  }
  const row = db
    .prepare(
      `SELECT password_hash, password_claimed FROM users WHERE role = 'kepala_toko' ORDER BY id ASC LIMIT 1`
    )
    .get() as { password_hash: string; password_claimed: number } | undefined;

  if (row && row.password_claimed === 1 && row.password_hash.includes(':')) {
    return { configured: true, source: 'db' };
  }
  return { configured: false, source: 'none' };
}

function formatDateOffset(daysOffset: number, hours = 9, minutes = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  d.setHours(hours, minutes, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}

function formatDateOnlyOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const BUILTIN_SERVICES: Array<{
  name: string;
  category: string;
  unit_type: ServiceUnitType;
  price_per_kg: number;
  estimated_hours: number;
  description: string;
}> = [
  {
    name: 'Cuci Komplit Reguler',
    category: 'Kiloan',
    unit_type: 'kg',
    price_per_kg: 25000,
    estimated_hours: 48,
    description: 'Cuci bersih, pengeringan, setrika uap rapi, dan parfum',
  },
  {
    name: 'Cuci Komplit Ekspres',
    category: 'Kiloan',
    unit_type: 'kg',
    price_per_kg: 38000,
    estimated_hours: 24,
    description: 'Layanan kilat 24 jam cuci bersih dan setrika uap',
  },
  {
    name: 'Cuci Kering Lipat',
    category: 'Kiloan',
    unit_type: 'kg',
    price_per_kg: 18000,
    estimated_hours: 24,
    description: 'Cuci bersih, pengeringan higienis, dan lipat rapi',
  },
  {
    name: 'Setrika Saja',
    category: 'Kiloan',
    unit_type: 'kg',
    price_per_kg: 16000,
    estimated_hours: 24,
    description: 'Setrika uap halus dengan pelicin pakaian',
  },
  {
    name: 'Bedcover & Selimut',
    category: 'Kiloan',
    unit_type: 'kg',
    price_per_kg: 50000,
    estimated_hours: 48,
    description: 'Pencucian khusus ukuran besar dengan anti-tungau',
  },
  {
    name: 'Karpet Kecil / Sajadah',
    category: 'Karpet',
    unit_type: 'pcs',
    price_per_kg: 35000,
    estimated_hours: 72,
    description: 'Cuci bersih satuan karpet kecil, keset tebal, atau sajadah',
  },
  {
    name: 'Karpet Standar (Ruang Tamu)',
    category: 'Karpet',
    unit_type: 'pcs',
    price_per_kg: 65000,
    estimated_hours: 72,
    description: 'Cuci & vakum karpet ruang tamu ukuran standar',
  },
  {
    name: 'Karpet Besar / Tebal',
    category: 'Karpet',
    unit_type: 'pcs',
    price_per_kg: 95000,
    estimated_hours: 72,
    description: 'Cuci mendalam karpet bulu tebal atau ukuran jumbo anti-jamur',
  },
  {
    name: 'Cuci Tas Harian / Ransel',
    category: 'Tas & Sepatu',
    unit_type: 'pcs',
    price_per_kg: 35000,
    estimated_hours: 48,
    description: 'Cuci satuan tas ransel, tas sekolah, atau selempang',
  },
  {
    name: 'Cuci Tas Besar / Koper Kain',
    category: 'Tas & Sepatu',
    unit_type: 'pcs',
    price_per_kg: 60000,
    estimated_hours: 72,
    description: 'Cuci & perawatan tas gunung, travel bag, atau koper kain',
  },
  {
    name: 'Cuci Sepatu Reguler / Sneakers',
    category: 'Tas & Sepatu',
    unit_type: 'pasang',
    price_per_kg: 35000,
    estimated_hours: 48,
    description: 'Pembersihan menyeluruh sepatu kanvas, sneakers, dan olahraga',
  },
  {
    name: 'Cuci Sepatu Deep Clean / Boots',
    category: 'Tas & Sepatu',
    unit_type: 'pasang',
    price_per_kg: 55000,
    estimated_hours: 72,
    description: 'Perawatan detail sepatu kulit, suede, atau boots beserta deodorizer',
  },
  {
    name: 'Gorden Kecil',
    category: 'Gorden',
    unit_type: 'pcs',
    price_per_kg: 25000,
    estimated_hours: 48,
    description: 'Cuci & setrika uap gorden jendela kecil / vitrase ringan',
  },
  {
    name: 'Gorden Pendek',
    category: 'Gorden',
    unit_type: 'pcs',
    price_per_kg: 30000,
    estimated_hours: 48,
    description: 'Cuci & setrika uap gorden ukuran pendek',
  },
  {
    name: 'Gorden Panjang',
    category: 'Gorden',
    unit_type: 'pcs',
    price_per_kg: 45000,
    estimated_hours: 48,
    description: 'Cuci & setrika uap gorden panjang sebatas lantai',
  },
  {
    name: 'Gorden Besar',
    category: 'Gorden',
    unit_type: 'pcs',
    price_per_kg: 55000,
    estimated_hours: 72,
    description: 'Cuci gorden kain tebal / blackout ukuran lebar & besar',
  },
  {
    name: 'Boneka Kecil',
    category: 'Boneka',
    unit_type: 'pcs',
    price_per_kg: 15000,
    estimated_hours: 48,
    description: 'Cuci higienis boneka ukuran kecil (< 30 cm) + pengeringan lembut',
  },
  {
    name: 'Boneka Pendek',
    category: 'Boneka',
    unit_type: 'pcs',
    price_per_kg: 25000,
    estimated_hours: 48,
    description: 'Cuci higienis boneka ukuran sedang / pendek (30–50 cm)',
  },
  {
    name: 'Boneka Panjang',
    category: 'Boneka',
    unit_type: 'pcs',
    price_per_kg: 35000,
    estimated_hours: 48,
    description: 'Cuci higienis boneka panjang / guling karakter (> 50 cm)',
  },
  {
    name: 'Boneka Besar',
    category: 'Boneka',
    unit_type: 'pcs',
    price_per_kg: 45000,
    estimated_hours: 72,
    description: 'Cuci mendalam boneka jumbo / beruang besar anti-tungau',
  },
];

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL DEFAULT '',
      password_claimed INTEGER NOT NULL DEFAULT 0,
      role TEXT NOT NULL CHECK (role IN ('kepala_toko', 'pegawai')),
      phone TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      address TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL DEFAULT 'Kiloan',
      unit_type TEXT NOT NULL DEFAULT 'kg',
      price_per_kg INTEGER NOT NULL,
      estimated_hours INTEGER NOT NULL DEFAULT 48,
      description TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      customer_code_snapshot TEXT NOT NULL DEFAULT '',
      customer_name_snapshot TEXT NOT NULL DEFAULT '',
      customer_phone_snapshot TEXT NOT NULL DEFAULT '',
      customer_address_snapshot TEXT NOT NULL DEFAULT '',
      service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      entry_date TEXT NOT NULL,
      estimated_finish_date TEXT NOT NULL,
      weight_kg REAL NOT NULL,
      price_per_kg INTEGER NOT NULL,
      total_amount INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Cuci', 'Gosok', 'Selesai', 'Dibatalkan')) DEFAULT 'Cuci',
      notes TEXT NOT NULL DEFAULT '',
      cancel_request_status TEXT NOT NULL CHECK (cancel_request_status IN ('None', 'Pending', 'Approved', 'Rejected')) DEFAULT 'None',
      cancel_reason TEXT NOT NULL DEFAULT '',
      cancel_requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      cancel_requested_by_name TEXT NOT NULL DEFAULT '',
      cancel_requested_at TEXT,
      cancel_reviewed_by_name TEXT NOT NULL DEFAULT '',
      cancel_review_note TEXT NOT NULL DEFAULT '',
      cancel_reviewed_at TEXT,
      customer_notified INTEGER NOT NULL DEFAULT 0,
      customer_notified_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      amount INTEGER NOT NULL,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('Tunai', 'QRIS', 'Transfer Bank')) DEFAULT 'Tunai',
      payment_status TEXT NOT NULL CHECK (payment_status IN ('Lunas', 'Belum Lunas')) DEFAULT 'Lunas',
      paid_at TEXT,
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      amount INTEGER NOT NULL,
      expense_date TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      previous_status TEXT,
      new_status TEXT NOT NULL CHECK (new_status IN ('Cuci', 'Gosok', 'Selesai', 'Dibatalkan')),
      changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      changed_by_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      changed_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orders_entry_date ON orders(entry_date);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
    CREATE INDEX IF NOT EXISTS idx_status_history_order ON status_history(order_id);
  `);

  // Migrasi aman untuk database lama: tambah kolom password_claimed dan hapus hash demo bawaan
  const userCols = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
  const hasClaimedCol = userCols.some((c) => c.name === 'password_claimed');
  if (!hasClaimedCol) {
    db.exec(`ALTER TABLE users ADD COLUMN password_claimed INTEGER NOT NULL DEFAULT 0;`);
    db.exec(`UPDATE users SET password_hash = '', password_claimed = 0;`);
  }

  // Migrasi kolom category dan unit_type pada tabel services
  const serviceCols = db.prepare(`PRAGMA table_info(services)`).all() as Array<{ name: string }>;
  if (!serviceCols.some((c) => c.name === 'category')) {
    db.exec(`ALTER TABLE services ADD COLUMN category TEXT NOT NULL DEFAULT 'Kiloan';`);
  }
  if (!serviceCols.some((c) => c.name === 'unit_type')) {
    db.exec(`ALTER TABLE services ADD COLUMN unit_type TEXT NOT NULL DEFAULT 'kg';`);
  }

  // Migrasi aman untuk tabel orders (snapshot pelanggan + status 'Dibatalkan' + pembatalan + notifikasi)
  const orderCols = db.prepare(`PRAGMA table_info(orders)`).all() as Array<{
    name: string;
    notnull: number;
  }>;
  const orderTableSqlRow = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'orders'`)
    .get() as { sql?: string } | undefined;
  const orderTableSql = orderTableSqlRow?.sql ?? '';
  const customerIdCol = orderCols.find((c) => c.name === 'customer_id');
  const hasSnapshotCols = orderCols.some((c) => c.name === 'customer_name_snapshot');
  const hasCancelCols = orderCols.some((c) => c.name === 'cancel_request_status');
  const hasNotifiedCols = orderCols.some((c) => c.name === 'customer_notified');
  const hasCancelledStatusCheck = orderTableSql.includes("'Dibatalkan'");

  const needsOrderMigration =
    !hasSnapshotCols ||
    !hasCancelCols ||
    !hasNotifiedCols ||
    !hasCancelledStatusCheck ||
    Boolean(customerIdCol && Number(customerIdCol.notnull) === 1) ||
    /customer_id[^,\n]*ON DELETE RESTRICT/i.test(orderTableSql);

  if (needsOrderMigration) {
    db.pragma('foreign_keys = OFF');
    try {
      const selectSnapCode = hasSnapshotCols
        ? `COALESCE(NULLIF(o.customer_code_snapshot, ''), c.customer_code, '')`
        : `COALESCE(c.customer_code, '')`;
      const selectSnapName = hasSnapshotCols
        ? `COALESCE(NULLIF(o.customer_name_snapshot, ''), c.name, '')`
        : `COALESCE(c.name, '')`;
      const selectSnapPhone = hasSnapshotCols
        ? `COALESCE(NULLIF(o.customer_phone_snapshot, ''), c.phone, '')`
        : `COALESCE(c.phone, '')`;
      const selectSnapAddr = hasSnapshotCols
        ? `COALESCE(NULLIF(o.customer_address_snapshot, ''), c.address, '')`
        : `COALESCE(c.address, '')`;

      const selectCancelReqStatus = hasCancelCols
        ? `COALESCE(o.cancel_request_status, 'None')`
        : `'None'`;
      const selectCancelReason = hasCancelCols ? `COALESCE(o.cancel_reason, '')` : `''`;
      const selectCancelReqBy = hasCancelCols ? `o.cancel_requested_by` : `NULL`;
      const selectCancelReqByName = hasCancelCols
        ? `COALESCE(o.cancel_requested_by_name, '')`
        : `''`;
      const selectCancelReqAt = hasCancelCols ? `o.cancel_requested_at` : `NULL`;
      const selectCancelRevByName = hasCancelCols
        ? `COALESCE(o.cancel_reviewed_by_name, '')`
        : `''`;
      const selectCancelRevNote = hasCancelCols ? `COALESCE(o.cancel_review_note, '')` : `''`;
      const selectCancelRevAt = hasCancelCols ? `o.cancel_reviewed_at` : `NULL`;
      const selectCustNotified = hasNotifiedCols ? `COALESCE(o.customer_notified, 0)` : `0`;
      const selectCustNotifiedAt = hasNotifiedCols ? `o.customer_notified_at` : `NULL`;

      const migrateOrdersTx = db.transaction(() => {
        db.exec(`
          CREATE TABLE orders_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_number TEXT NOT NULL UNIQUE,
            customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
            customer_code_snapshot TEXT NOT NULL DEFAULT '',
            customer_name_snapshot TEXT NOT NULL DEFAULT '',
            customer_phone_snapshot TEXT NOT NULL DEFAULT '',
            customer_address_snapshot TEXT NOT NULL DEFAULT '',
            service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
            created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
            entry_date TEXT NOT NULL,
            estimated_finish_date TEXT NOT NULL,
            weight_kg REAL NOT NULL,
            price_per_kg INTEGER NOT NULL,
            total_amount INTEGER NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('Cuci', 'Gosok', 'Selesai', 'Dibatalkan')) DEFAULT 'Cuci',
            notes TEXT NOT NULL DEFAULT '',
            cancel_request_status TEXT NOT NULL CHECK (cancel_request_status IN ('None', 'Pending', 'Approved', 'Rejected')) DEFAULT 'None',
            cancel_reason TEXT NOT NULL DEFAULT '',
            cancel_requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
            cancel_requested_by_name TEXT NOT NULL DEFAULT '',
            cancel_requested_at TEXT,
            cancel_reviewed_by_name TEXT NOT NULL DEFAULT '',
            cancel_review_note TEXT NOT NULL DEFAULT '',
            cancel_reviewed_at TEXT,
            customer_notified INTEGER NOT NULL DEFAULT 0,
            customer_notified_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
          );

          INSERT INTO orders_new (
            id, order_number, customer_id,
            customer_code_snapshot, customer_name_snapshot,
            customer_phone_snapshot, customer_address_snapshot,
            service_id, created_by, entry_date, estimated_finish_date,
            weight_kg, price_per_kg, total_amount, status, notes,
            cancel_request_status, cancel_reason, cancel_requested_by,
            cancel_requested_by_name, cancel_requested_at,
            cancel_reviewed_by_name, cancel_review_note, cancel_reviewed_at,
            customer_notified, customer_notified_at,
            created_at, updated_at
          )
          SELECT
            o.id,
            o.order_number,
            o.customer_id,
            ${selectSnapCode},
            ${selectSnapName},
            ${selectSnapPhone},
            ${selectSnapAddr},
            o.service_id,
            o.created_by,
            o.entry_date,
            o.estimated_finish_date,
            o.weight_kg,
            o.price_per_kg,
            o.total_amount,
            o.status,
            o.notes,
            ${selectCancelReqStatus},
            ${selectCancelReason},
            ${selectCancelReqBy},
            ${selectCancelReqByName},
            ${selectCancelReqAt},
            ${selectCancelRevByName},
            ${selectCancelRevNote},
            ${selectCancelRevAt},
            ${selectCustNotified},
            ${selectCustNotifiedAt},
            o.created_at,
            o.updated_at
          FROM orders o
          LEFT JOIN customers c ON c.id = o.customer_id;

          DROP TABLE orders;
          ALTER TABLE orders_new RENAME TO orders;

          CREATE INDEX IF NOT EXISTS idx_orders_entry_date ON orders(entry_date);
          CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
          CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
        `);
      });
      migrateOrdersTx();
    } finally {
      db.pragma('foreign_keys = ON');
    }

    const fkIssues = db.prepare(`PRAGMA foreign_key_check`).all();
    if (fkIssues.length > 0) {
      throw new Error('Integritas relasi database tidak valid setelah migrasi tabel orders.');
    }
  }

  // Migrasi status_history agar mendukung status 'Dibatalkan'
  const historySqlRow = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'status_history'`)
    .get() as { sql?: string } | undefined;
  const historySql = historySqlRow?.sql ?? '';
  if (!historySql.includes("'Dibatalkan'")) {
    db.pragma('foreign_keys = OFF');
    try {
      const migrateHistoryTx = db.transaction(() => {
        db.exec(`
          CREATE TABLE status_history_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
            previous_status TEXT,
            new_status TEXT NOT NULL CHECK (new_status IN ('Cuci', 'Gosok', 'Selesai', 'Dibatalkan')),
            changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
            changed_by_name TEXT NOT NULL,
            notes TEXT NOT NULL DEFAULT '',
            changed_at TEXT NOT NULL
          );

          INSERT INTO status_history_new (id, order_id, previous_status, new_status, changed_by, changed_by_name, notes, changed_at)
          SELECT id, order_id, previous_status, new_status, changed_by, changed_by_name, notes, changed_at
          FROM status_history;

          DROP TABLE status_history;
          ALTER TABLE status_history_new RENAME TO status_history;
          CREATE INDEX IF NOT EXISTS idx_status_history_order ON status_history(order_id);
        `);
      });
      migrateHistoryTx();
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }

  const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (Number(userCount.count) === 0) {
    seedInitialData();
  } else {
    // Pastikan seluruh katalog layanan (kiloan & satuan: karpet, tas, sepatu, gorden, boneka) selalu tersedia
    db.transaction(() => {
      const upsertStmt = db.prepare(
        `INSERT OR IGNORE INTO services (name, category, unit_type, price_per_kg, estimated_hours, description, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`
      );
      const syncMetaStmt = db.prepare(
        `UPDATE services SET category = ?, unit_type = ? WHERE name = ?`
      );
      for (const svc of BUILTIN_SERVICES) {
        upsertStmt.run(
          svc.name,
          svc.category,
          svc.unit_type,
          svc.price_per_kg,
          svc.estimated_hours,
          svc.description
        );
        syncMetaStmt.run(svc.category, svc.unit_type, svc.name);
      }
    })();

    // Pastikan pelanggan dari pesanan yang masih berjalan (Cuci/Gosok) selalu ada di tabel customers
    const orphanActiveOrders = db
      .prepare(
        `SELECT DISTINCT customer_code_snapshot, customer_name_snapshot, customer_phone_snapshot, customer_address_snapshot
         FROM orders
         WHERE customer_id IS NULL AND status IN ('Cuci', 'Gosok') AND trim(customer_name_snapshot) != ''`
      )
      .all() as Array<{
      customer_code_snapshot: string;
      customer_name_snapshot: string;
      customer_phone_snapshot: string;
      customer_address_snapshot: string;
    }>;

    if (orphanActiveOrders.length > 0) {
      db.transaction(() => {
        for (const o of orphanActiveOrders) {
          const cleanPhone = (o.customer_phone_snapshot || '-').trim();
          const normalizedPhone = cleanPhone.replace(/[-\s]/g, '');
          let custId: number | null = null;
          if (normalizedPhone) {
            const existing = db
              .prepare(
                `SELECT id FROM customers WHERE replace(replace(phone, '-', ''), ' ', '') = ? LIMIT 1`
              )
              .get(normalizedPhone) as { id: number } | undefined;
            if (existing) {
              custId = Number(existing.id);
            }
          }
          if (!custId) {
            const lastCodeRow = db
              .prepare(`SELECT customer_code FROM customers ORDER BY id DESC LIMIT 1`)
              .get() as { customer_code: string } | undefined;
            const match = lastCodeRow?.customer_code.match(/PLG-(\d+)/);
            const nextCode =
              o.customer_code_snapshot &&
              !db
                .prepare(`SELECT id FROM customers WHERE customer_code = ?`)
                .get(o.customer_code_snapshot)
                ? o.customer_code_snapshot
                : `PLG-${String(match ? parseInt(match[1], 10) + 1 : 1).padStart(3, '0')}`;
            const ins = db
              .prepare(
                `INSERT INTO customers (customer_code, name, phone, address, created_at, updated_at)
                 VALUES (?, ?, ?, ?, datetime('now', 'localtime'), datetime('now', 'localtime'))`
              )
              .run(
                nextCode,
                o.customer_name_snapshot.trim(),
                cleanPhone,
                (o.customer_address_snapshot || '-').trim()
              );
            custId = Number(ins.lastInsertRowid);
          }
          db.prepare(
            `UPDATE orders SET customer_id = ? WHERE customer_id IS NULL AND customer_name_snapshot = ? AND customer_phone_snapshot = ?`
          ).run(custId, o.customer_name_snapshot, o.customer_phone_snapshot);
        }
      })();
    }

    // Bersihkan riwayat pesanan selesai yang pelanggannya sudah terhapus (sisa data lama)
    const orphanFinishedCount = Number(
      (
        db
          .prepare(`SELECT COUNT(*) as count FROM orders WHERE customer_id IS NULL AND status = 'Selesai'`)
          .get() as { count: number }
      ).count
    );
    if (orphanFinishedCount > 0) {
      db.transaction(() => {
        db.prepare(
          `DELETE FROM status_history WHERE order_id IN (SELECT id FROM orders WHERE customer_id IS NULL AND status = 'Selesai')`
        ).run();
        db.prepare(
          `DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE customer_id IS NULL AND status = 'Selesai')`
        ).run();
        db.prepare(`DELETE FROM orders WHERE customer_id IS NULL AND status = 'Selesai'`).run();
      })();
    }

    // Sinkronkan tarif layanan lama ke tarif standar baru agar pendapatan & laporan keuangan selaras dan positif
    const legacyPriceMap: Array<{ name: string; oldPrice: number; newPrice: number }> = [
      { name: 'Cuci Komplit Reguler', oldPrice: 7000, newPrice: 25000 },
      { name: 'Cuci Komplit Ekspres', oldPrice: 12000, newPrice: 38000 },
      { name: 'Cuci Kering Lipat', oldPrice: 5500, newPrice: 18000 },
      { name: 'Setrika Saja', oldPrice: 5000, newPrice: 16000 },
      { name: 'Bedcover & Selimut', oldPrice: 15000, newPrice: 50000 },
    ];
    const hasLegacyReguler = db
      .prepare(`SELECT id FROM services WHERE name = 'Cuci Komplit Reguler' AND price_per_kg = 7000 LIMIT 1`)
      .get();
    if (hasLegacyReguler) {
      db.transaction(() => {
        for (const item of legacyPriceMap) {
          const svcRow = db
            .prepare(`SELECT id, price_per_kg FROM services WHERE name = ? LIMIT 1`)
            .get(item.name) as { id: number; price_per_kg: number } | undefined;
          if (!svcRow || Number(svcRow.price_per_kg) !== item.oldPrice) {
            continue;
          }
          db.prepare(`UPDATE services SET price_per_kg = ? WHERE id = ?`).run(
            item.newPrice,
            svcRow.id
          );
          const ordersToUpdate = db
            .prepare(
              `SELECT id, weight_kg FROM orders WHERE service_id = ? AND price_per_kg = ?`
            )
            .all(svcRow.id, item.oldPrice) as Array<{ id: number; weight_kg: number }>;
          for (const ord of ordersToUpdate) {
            const newTotal = Math.round(Number(ord.weight_kg) * item.newPrice);
            db.prepare(
              `UPDATE orders SET price_per_kg = ?, total_amount = ? WHERE id = ?`
            ).run(item.newPrice, newTotal, ord.id);
            db.prepare(`UPDATE payments SET amount = ? WHERE order_id = ?`).run(newTotal, ord.id);
          }
        }
      })();
    }
  }
}

function seedInitialData(): void {
  const seedTransaction = db.transaction(() => {
    const insertUser = db.prepare(`
      INSERT INTO users (name, username, email, password_hash, password_claimed, role, phone, avatar_url)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const kepalaResult = insertUser.run(
      'Budi Santoso',
      'kepalatoko',
      'kepalatoko@laundrypro.id',
      '',
      0,
      'kepala_toko',
      '0812-8890-1122',
      '/src/assets/images/avatar_kepala_toko_1795792616292.jpg'
    );
    const pegawaiResult = insertUser.run(
      'Ratna Sari',
      'pegawai',
      'ratna@laundrypro.id',
      '',
      0,
      'pegawai',
      '0813-4455-7788',
      '/src/assets/images/avatar_pegawai_laundry_1795792617302.jpg'
    );

    const kepalaId = Number(kepalaResult.lastInsertRowid);
    const pegawaiId = Number(pegawaiResult.lastInsertRowid);

    const insertService = db.prepare(`
      INSERT OR IGNORE INTO services (name, category, unit_type, price_per_kg, estimated_hours, description)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const findService = db.prepare(`SELECT id FROM services WHERE name = ? LIMIT 1`);

    const serviceIds: number[] = [];
    for (const s of BUILTIN_SERVICES) {
      const res = insertService.run(
        s.name,
        s.category,
        s.unit_type,
        s.price_per_kg,
        s.estimated_hours,
        s.description
      );
      if (Number(res.changes) > 0) {
        serviceIds.push(Number(res.lastInsertRowid));
      } else {
        const existingRow = findService.get(s.name) as { id: number } | undefined;
        if (existingRow) {
          serviceIds.push(Number(existingRow.id));
        }
      }
    }

    const insertCustomer = db.prepare(`
      INSERT INTO customers (customer_code, name, phone, address, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);

    const customers = [
      ['PLG-001', 'Siti Aminah', '0812-3456-7890', 'Jl. Merdeka No. 14, Menteng'],
      ['PLG-002', 'Andi Wijaya', '0813-9876-5432', 'Jl. Sudirman Kav. 22, Kebayoran Baru'],
      ['PLG-003', 'Dewi Lestari', '0856-7712-3344', 'Perum Permata Hijau Blok C4 No. 8'],
      ['PLG-004', 'Rizky Pratama', '0819-2233-4455', 'Jl. Kemang Timur No. 45'],
      ['PLG-005', 'Nadia Kusuma', '0878-5566-1199', 'Apartemen Senopati Suite Tower B Lt. 12'],
      ['PLG-006', 'Hendra Gunawan', '0811-6677-8899', 'Jl. Dharmawangsa VIII No. 19'],
      ['PLG-007', 'Putri Maharani', '0821-3344-9900', 'Jl. Cipete Raya No. 72'],
      ['PLG-008', 'Fajar Nugroho', '0852-9011-2233', 'Komplek Taman Aries Blok E2 No. 5'],
    ];

    const customerIds: number[] = [];
    for (let i = 0; i < customers.length; i++) {
      const c = customers[i];
      const res = insertCustomer.run(c[0], c[1], c[2], c[3], formatDateOffset(-25 + i * 2, 10, 0));
      customerIds.push(Number(res.lastInsertRowid));
    }

    const insertOrder = db.prepare(`
      INSERT INTO orders (
        order_number, customer_id,
        customer_code_snapshot, customer_name_snapshot,
        customer_phone_snapshot, customer_address_snapshot,
        service_id, created_by,
        entry_date, estimated_finish_date, weight_kg, price_per_kg,
        total_amount, status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertPayment = db.prepare(`
      INSERT INTO payments (order_id, amount, payment_method, payment_status, paid_at, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const insertHistory = db.prepare(`
      INSERT INTO status_history (order_id, previous_status, new_status, changed_by, changed_by_name, notes, changed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const seedOrders: Array<{
      dayOffset: number;
      hour: number;
      min: number;
      seq: string;
      custIdx: number;
      svcIdx: number;
      weight: number;
      status: OrderStatus;
      payMethod: 'Tunai' | 'QRIS' | 'Transfer Bank';
      payStatus: PaymentStatus;
      notes: string;
    }> = [
      {
        dayOffset: 0, hour: 8, min: 15, seq: '001',
        custIdx: 0, svcIdx: 0, weight: 5.5, status: 'Selesai',
        payMethod: 'QRIS', payStatus: 'Lunas',
        notes: 'Pisahkan kemeja putih, pewangi lavender',
      },
      {
        dayOffset: 0, hour: 8, min: 45, seq: '002',
        custIdx: 1, svcIdx: 1, weight: 4.0, status: 'Gosok',
        payMethod: 'Tunai', payStatus: 'Lunas',
        notes: 'Ambil sore ini jam 17.00',
      },
      {
        dayOffset: 0, hour: 9, min: 20, seq: '003',
        custIdx: 2, svcIdx: 0, weight: 7.2, status: 'Cuci',
        payMethod: 'Transfer Bank', payStatus: 'Lunas',
        notes: 'Banyak pakaian anak, gunakan deterjen lembut',
      },
      {
        dayOffset: 0, hour: 10, min: 5, seq: '004',
        custIdx: 3, svcIdx: 4, weight: 3.5, status: 'Cuci',
        payMethod: 'QRIS', payStatus: 'Belum Lunas',
        notes: '2 bedcover king size',
      },
      {
        dayOffset: 0, hour: 11, min: 10, seq: '005',
        custIdx: 4, svcIdx: 3, weight: 4.5, status: 'Gosok',
        payMethod: 'Tunai', payStatus: 'Lunas',
        notes: 'Setrika lipat rapi untuk perjalanan dinas',
      },
      {
        dayOffset: -1, hour: 9, min: 30, seq: '001',
        custIdx: 5, svcIdx: 0, weight: 6.0, status: 'Selesai',
        payMethod: 'QRIS', payStatus: 'Lunas',
        notes: 'Pakaian kerja harian',
      },
      {
        dayOffset: -1, hour: 13, min: 15, seq: '002',
        custIdx: 6, svcIdx: 1, weight: 3.0, status: 'Selesai',
        payMethod: 'Tunai', payStatus: 'Lunas',
        notes: 'Ekspres selesai tepat waktu',
      },
      {
        dayOffset: -1, hour: 16, min: 0, seq: '003',
        custIdx: 7, svcIdx: 2, weight: 8.5, status: 'Gosok',
        payMethod: 'Transfer Bank', payStatus: 'Lunas',
        notes: 'Sprei dan handuk hotel',
      },
      {
        dayOffset: -2, hour: 10, min: 20, seq: '001',
        custIdx: 0, svcIdx: 0, weight: 4.8, status: 'Selesai',
        payMethod: 'Tunai', payStatus: 'Lunas', notes: '',
      },
      {
        dayOffset: -2, hour: 14, min: 40, seq: '002',
        custIdx: 2, svcIdx: 4, weight: 5.0, status: 'Selesai',
        payMethod: 'QRIS', payStatus: 'Lunas', notes: 'Selimut tebal',
      },
      {
        dayOffset: -3, hour: 9, min: 10, seq: '001',
        custIdx: 1, svcIdx: 0, weight: 6.5, status: 'Selesai',
        payMethod: 'QRIS', payStatus: 'Lunas', notes: '',
      },
      {
        dayOffset: -4, hour: 11, min: 35, seq: '001',
        custIdx: 3, svcIdx: 1, weight: 4.2, status: 'Selesai',
        payMethod: 'Tunai', payStatus: 'Lunas', notes: 'Butuh cepat',
      },
      {
        dayOffset: -5, hour: 15, min: 5, seq: '001',
        custIdx: 4, svcIdx: 0, weight: 9.0, status: 'Selesai',
        payMethod: 'Transfer Bank', payStatus: 'Lunas', notes: 'Cucian mingguan keluarga',
      },
      {
        dayOffset: -6, hour: 10, min: 50, seq: '001',
        custIdx: 5, svcIdx: 2, weight: 7.5, status: 'Selesai',
        payMethod: 'Tunai', payStatus: 'Lunas', notes: '',
      },
      {
        dayOffset: -12, hour: 9, min: 0, seq: '001',
        custIdx: 6, svcIdx: 0, weight: 10.0, status: 'Selesai',
        payMethod: 'Transfer Bank', payStatus: 'Lunas', notes: 'Pesanan rutin bulanan',
      },
      {
        dayOffset: -18, hour: 14, min: 0, seq: '001',
        custIdx: 7, svcIdx: 4, weight: 6.0, status: 'Selesai',
        payMethod: 'QRIS', payStatus: 'Lunas', notes: '',
      },
      {
        dayOffset: -35, hour: 10, min: 0, seq: '001',
        custIdx: 1, svcIdx: 0, weight: 12.0, status: 'Selesai',
        payMethod: 'Tunai', payStatus: 'Lunas', notes: 'Paket keluarga bulan lalu',
      },
      {
        dayOffset: -65, hour: 11, min: 0, seq: '001',
        custIdx: 3, svcIdx: 1, weight: 8.0, status: 'Selesai',
        payMethod: 'Transfer Bank', payStatus: 'Lunas', notes: '',
      },
    ];

    for (const o of seedOrders) {
      const svc = BUILTIN_SERVICES[o.svcIdx];
      const pricePerKg = svc.price_per_kg;
      const estHours = svc.estimated_hours;
      const totalAmount = Math.round(o.weight * pricePerKg);

      const entryStr = formatDateOffset(o.dayOffset, o.hour, o.min);
      const dateTag = entryStr.slice(0, 10).replace(/-/g, '');
      const orderNumber = `LND-${dateTag}-${o.seq}`;

      const estFinishDateObj = new Date(entryStr.replace(' ', 'T'));
      estFinishDateObj.setHours(estFinishDateObj.getHours() + estHours);
      const pad = (n: number) => String(n).padStart(2, '0');
      const estFinishStr = `${estFinishDateObj.getFullYear()}-${pad(estFinishDateObj.getMonth() + 1)}-${pad(estFinishDateObj.getDate())} ${pad(estFinishDateObj.getHours())}:${pad(estFinishDateObj.getMinutes())}:00`;

      const cust = customers[o.custIdx];
      const orderRes = insertOrder.run(
        orderNumber,
        customerIds[o.custIdx],
        cust[0],
        cust[1],
        cust[2],
        cust[3],
        serviceIds[o.svcIdx],
        kepalaId,
        entryStr,
        estFinishStr,
        o.weight,
        pricePerKg,
        totalAmount,
        o.status,
        o.notes,
        entryStr,
        entryStr
      );
      const orderId = Number(orderRes.lastInsertRowid);

      insertPayment.run(
        orderId,
        totalAmount,
        o.payMethod,
        o.payStatus,
        o.payStatus === 'Lunas' ? entryStr : null,
        kepalaId
      );

      insertHistory.run(
        orderId,
        null,
        'Cuci',
        kepalaId,
        'Budi Santoso',
        'Pesanan diterima dan masuk tahap pencucian',
        entryStr
      );

      if (o.status === 'Gosok' || o.status === 'Selesai') {
        insertHistory.run(
          orderId,
          'Cuci',
          'Gosok',
          pegawaiId,
          'Ratna Sari',
          'Cucian selesai dikeringkan, lanjut proses setrika uap',
          formatDateOffset(o.dayOffset, Math.min(20, o.hour + 3), o.min)
        );
      }

      if (o.status === 'Selesai') {
        insertHistory.run(
          orderId,
          'Gosok',
          'Selesai',
          pegawaiId,
          'Ratna Sari',
          'Pakaian rapi, dikemas dan siap diambil pelanggan',
          formatDateOffset(o.dayOffset, Math.min(21, o.hour + 5), o.min)
        );
      }
    }

    const insertExpense = db.prepare(`
      INSERT INTO expenses (title, category, amount, expense_date, notes, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const seedExpenses = [
      ['Pembelian Deterjen Cair 20L & Pelembut', 'Deterjen & Pewangi', 185000, formatDateOnlyOffset(0), 'Stok sabun cuci utama mingguan'],
      ['Parfum Laundry Sakura & Plastik Packing', 'Deterjen & Pewangi', 95000, formatDateOnlyOffset(-2), 'Restok kemasan dan pewangi'],
      ['Tagihan Listrik & Air PDAM', 'Listrik & Air', 420000, formatDateOnlyOffset(-5), 'Pemakaian mesin pengering dan setrika uap'],
      ['Servis Berkala Mesin Pengering #2', 'Perawatan Mesin', 175000, formatDateOnlyOffset(-10), 'Pembersihan filter & belt'],
      ['Gaji & Uang Makan Pegawai', 'Gaji Pegawai', 1250000, formatDateOnlyOffset(-15), 'Pembayaran periode tengah bulan'],
      ['Token Listrik Toko Bulan Lalu', 'Listrik & Air', 390000, formatDateOnlyOffset(-34), 'Operasional bulanan'],
    ];

    for (const exp of seedExpenses) {
      insertExpense.run(exp[0], exp[1], exp[2], exp[3], exp[4], kepalaId);
    }
  });

  seedTransaction();
}

export function getLocalTodayDate(): string {
  return formatDateOnlyOffset(0);
}
