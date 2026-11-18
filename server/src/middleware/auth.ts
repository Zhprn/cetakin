import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { one } from '../db.js';
import type { AdminUserRow } from '../types.js';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: AdminUserRow['role'];
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

export function signToken(u: AdminUserRow) {
  return jwt.sign({ sub: u.id }, config.jwtSecret, { expiresIn: '12h' });
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : (req.query.token as string | undefined);
  if (!token) return res.status(401).json({ error: 'Silakan login terlebih dahulu' });
  try {
    const payload = jwt.verify(token, config.jwtSecret) as unknown as { sub: number };
    const u = one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', payload.sub);
    if (!u || !u.active) return res.status(401).json({ error: 'Akun tidak aktif' });
    req.user = { id: u.id, name: u.name, email: u.email, role: u.role };
    next();
  } catch {
    return res.status(401).json({ error: 'Sesi login berakhir, silakan login ulang' });
  }
}

/** Super admin: semua menu termasuk tarif & pengaturan. Operator: dashboard, transaksi, pelanggan, cetak ulang. */
export function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== 'super_admin') return res.status(403).json({ error: 'Hanya super admin yang dapat mengakses menu ini' });
  next();
}
