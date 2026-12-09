import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from './db.js';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = (process.env.SESSION_SECRET || '').trim();
  return configured.length > 0 ? configured : EPHEMERAL_SESSION_SECRET;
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
    // Kepala Toko session has no time limit (remains active until manual logout or server secret rotation)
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

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi tidak valid. Silakan masuk kembali.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({
      error: 'Sesi tidak lagi cocok (server baru dimulai ulang). Silakan masuk kembali.',
    });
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
