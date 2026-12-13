import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';
import {
  getClaimedAdminPasswordHash,
  isEphemeralStorage,
  type UserRole,
} from './db.js';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function deriveSigningKey(secretMaterial: string, salt: string): Buffer {
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(secretMaterial, 'utf8'),
      Buffer.from(salt, 'utf8'),
      Buffer.from('laundry-session-signing-v1', 'utf8'),
      32
    )
  );
}

function hasStableEnvSecret(): boolean {
  return Boolean(
    (process.env.SESSION_SECRET || '').trim() ||
      (process.env.ADMIN_PASSWORD || '').trim()
  );
}

function getSessionSecret(): string | Buffer {
  // 1. Explicit SESSION_SECRET env var (highest priority)
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (configured.length > 0) {
    return configured;
  }

  // 2. Domain-separated HKDF key from server-only ADMIN_PASSWORD env var
  //    Ensures identical token verification across all concurrent Vercel / Cloud Run instances
  const adminPassword = (process.env.ADMIN_PASSWORD || '').trim();
  if (adminPassword.length > 0) {
    const scope = `${process.env.VERCEL_PROJECT_ID || 'default'}:${process.env.VERCEL_ENV || 'runtime'}`;
    return deriveSigningKey(adminPassword, `env:${scope}`);
  }

  // 3. Domain-separated HKDF key from server-side scrypt hash (640-bit entropy inside SQLite)
  //    Keeps Kepala Toko logged in smoothly across restarts on persistent servers
  const claimedHash = getClaimedAdminPasswordHash();
  if (claimedHash) {
    return deriveSigningKey(claimedHash, 'db:kepala_toko');
  }

  // 4. First-run fallback before any secret or password exists
  return EPHEMERAL_SESSION_SECRET;
}

export interface AuthTokenPayload {
  id: number;
  name: string;
  username: string;
  email: string;
  role: UserRole;
  avatar_url: string;
  exp: number | null;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthTokenPayload;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function signAuthToken(user: Omit<AuthTokenPayload, 'exp'>): string {
  const payload: AuthTokenPayload = {
    ...user,
    // Kepala Toko session has no time limit (remains active until manual logout or password/secret rotation)
    exp: user.role === 'kepala_toko' ? null : Date.now() + 1000 * 60 * 60 * 12,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', getSessionSecret()).update(encodedPayload).digest()
  );
  return `${encodedPayload}.${signature}`;
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encodedPayload, signature] = parts;

    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', getSessionSecret()).update(encodedPayload).digest()
    );

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const decoded = JSON.parse(base64UrlDecode(encodedPayload)) as AuthTokenPayload;
    if (!decoded || (decoded.role !== 'kepala_toko' && decoded.role !== 'pegawai')) {
      return null;
    }
    if (decoded.exp === null) {
      return decoded.role === 'kepala_toko' ? decoded : null;
    }
    if (typeof decoded.exp !== 'number' || decoded.exp < Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

const SYNC_EPOCH = 'v2';
const MAX_SNAPSHOT_BYTES = 5 * 1024 * 1024;

export interface SignedDbSnapshot {
  rev: number;
  payload: string;
  sig: string;
}

function getSyncSigningKey(): Buffer {
  const baseSecret = getSessionSecret();
  const baseBuf = typeof baseSecret === 'string' ? Buffer.from(baseSecret, 'utf8') : baseSecret;
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      baseBuf,
      Buffer.from('laundry-sync-salt', 'utf8'),
      Buffer.from('laundry-db-sync-v2', 'utf8'),
      32
    )
  );
}

export function canSyncAcrossInstances(): boolean {
  return isEphemeralStorage() && hasStableEnvSecret();
}

export function signDbSnapshot(rev: number, rawBytes: Uint8Array): SignedDbSnapshot {
  const compressed = zlib.gzipSync(Buffer.from(rawBytes), { level: 6 });
  const payload = base64UrlEncode(compressed);
  const sig = base64UrlEncode(
    crypto
      .createHmac('sha256', getSyncSigningKey())
      .update(`${SYNC_EPOCH}.${rev}.${payload}`)
      .digest()
  );
  return { rev, payload, sig };
}

export function verifyAndDecodeDbSnapshot(snapshot: unknown): {
  rev: number;
  tag: string;
  bytes: Uint8Array;
} | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const candidate = snapshot as Partial<SignedDbSnapshot>;
  const rev = Number(candidate.rev);
  if (
    !Number.isInteger(rev) ||
    rev <= 0 ||
    typeof candidate.payload !== 'string' ||
    !candidate.payload ||
    typeof candidate.sig !== 'string' ||
    !candidate.sig
  ) {
    return null;
  }

  const expectedSig = base64UrlEncode(
    crypto
      .createHmac('sha256', getSyncSigningKey())
      .update(`${SYNC_EPOCH}.${rev}.${candidate.payload}`)
      .digest()
  );

  const sigBuf = Buffer.from(candidate.sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const padded =
      candidate.payload.replace(/-/g, '+').replace(/_/g, '/') +
      '==='.slice((candidate.payload.length + 3) % 4);
    const compressed = Buffer.from(padded, 'base64');
    const uncompressed = zlib.gunzipSync(compressed, { maxOutputLength: MAX_SNAPSHOT_BYTES });
    return { rev, tag: candidate.sig.slice(0, 16), bytes: new Uint8Array(uncompressed) };
  } catch {
    return null;
  }
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi tidak valid. Silakan masuk kembali.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  const payload = verifyAuthToken(token);
  if (!payload) {
    const message =
      isEphemeralStorage() && !hasStableEnvSecret()
        ? 'Sesi terputus karena server berpindah instance. Tambahkan ADMIN_PASSWORD atau SESSION_SECRET di Environment Variables Vercel lalu Redeploy.'
        : 'Sesi perlu diperbarui karena server baru dimulai ulang. Silakan masuk kembali.';
    res.status(401).json({ error: message });
    return;
  }

  req.user = payload;
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: 'Akses ditolak. Fitur ini hanya tersedia untuk Kepala Toko.',
      });
      return;
    }
    next();
  };
}
