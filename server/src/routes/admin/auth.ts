import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { nowIso, one, run } from '../../db.js';
import { createRouter } from '../../lib/router.js';
import { HttpError } from '../../lib/util.js';
import { requireAuth, signToken } from '../../middleware/auth.js';
import type { AdminUserRow } from '../../types.js';

export const authRouter = createRouter();

export function serializeUser(u: AdminUserRow) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    role: u.role,
    kioskScope: u.kiosk_scope,
    mustChangePassword: !!u.must_change_password,
    active: !!u.active,
    lastLogin: u.last_login,
    createdAt: u.created_at,
  };
}

// Pembatasan percobaan login sederhana per email
const attempts = new Map<string, { n: number; until: number }>();

authRouter.post('/login', async (req, res) => {
  const { email, password } = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
  const key = email.toLowerCase();
  const a = attempts.get(key);
  if (a && a.until > Date.now()) throw new HttpError(429, 'Terlalu banyak percobaan. Coba lagi dalam beberapa menit.');

  const u = one<AdminUserRow>('SELECT * FROM admin_users WHERE lower(email) = ?', key);
  if (!u || !(await bcrypt.compare(password, u.password_hash))) {
    const n = (a?.n ?? 0) + 1;
    attempts.set(key, { n, until: n >= 5 ? Date.now() + 5 * 60_000 : 0 });
    throw new HttpError(401, 'Email atau password salah');
  }
  if (!u.active) throw new HttpError(403, 'Akun dinonaktifkan. Hubungi super admin.');
  attempts.delete(key);
  run('UPDATE admin_users SET last_login = ? WHERE id = ?', nowIso(), u.id);
  res.json({ token: signToken(u), user: serializeUser({ ...u, last_login: nowIso() }) });
});

authRouter.get('/me', requireAuth, (req, res) => {
  const u = one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', req.user!.id)!;
  res.json(serializeUser(u));
});

authRouter.post('/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = z
    .object({ currentPassword: z.string(), newPassword: z.string().min(8, 'Password minimal 8 karakter') })
    .parse(req.body);
  const u = one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', req.user!.id)!;
  if (!(await bcrypt.compare(currentPassword, u.password_hash))) throw new HttpError(400, 'Password saat ini salah');
  run('UPDATE admin_users SET password_hash = ?, must_change_password = 0 WHERE id = ?', await bcrypt.hash(newPassword, 10), u.id);
  res.json({ ok: true });
});
