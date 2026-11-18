import type { CookieOptions, NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { one } from '../db.js';
import type { AdminUserRow } from '../types.js';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: AdminUserRow['role'];
  kioskScope: string;
  mustChangePassword: boolean;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

const ISSUER = 'cetakin-api';
const AUDIENCE = 'cetakin-admin';

export function signToken(u: AdminUserRow) {
  return jwt.sign({ sub: String(u.id), ver: u.token_version }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
    issuer: ISSUER,
    audience: AUDIENCE,
  });
}

/** Cookie httpOnly: tidak bisa dibaca JavaScript (aman dari pencurian token lewat XSS). */
export function cookieOptions(): CookieOptions {
  return { httpOnly: true, secure: config.isProd, sameSite: 'strict', path: '/', maxAge: 12 * 3600 * 1000 };
}

/** Verifikasi token + cek versi token & status akun di database (logout / nonaktif langsung berlaku). */
export async function verifyAdminToken(token: string): Promise<AuthUser | null> {
  let payload: { sub: string; ver: number };
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'], issuer: ISSUER, audience: AUDIENCE }) as typeof payload;
  } catch {
    return null;
  }
  const u = await one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', Number(payload.sub));
  if (!u || !u.active || u.token_version !== payload.ver) return null;
  return { id: u.id, name: u.name, email: u.email, role: u.role, kioskScope: u.kiosk_scope, mustChangePassword: !!u.must_change_password };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.[config.cookieName] as string | undefined;
    const user = token ? await verifyAdminToken(token) : null;
    if (!user) {
      res.clearCookie(config.cookieName, { ...cookieOptions(), maxAge: undefined });
      return res.status(401).json({ error: 'Silakan login terlebih dahulu' });
    }
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

/** User dengan password sementara wajib menggantinya sebelum bisa memakai menu lain. */
export function requirePasswordChanged(req: Request, res: Response, next: NextFunction) {
  if (req.user?.mustChangePassword) return res.status(403).json({ error: 'Ganti password sementara terlebih dahulu', code: 'MUST_CHANGE_PASSWORD' });
  next();
}

/** Super admin: semua menu termasuk tarif & pengaturan. Operator: dashboard, transaksi, pelanggan, cetak ulang. */
export function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== 'super_admin') return res.status(403).json({ error: 'Hanya super admin yang dapat mengakses menu ini' });
  next();
}

/** Operator yang dibatasi ke satu kiosk hanya boleh melihat data kiosk tersebut. */
export function scopedKioskId(req: Request): number | null {
  const s = req.user?.kioskScope ?? 'all';
  return req.user?.role === 'super_admin' || s === 'all' ? null : Number(s);
}
