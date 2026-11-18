import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../../config.js';
import { one, run } from '../../db.js';
import { createRouter } from '../../lib/router.js';
import { audit } from '../../lib/security.js';
import { HttpError } from '../../lib/util.js';
import { cookieOptions, requireAuth, signToken } from '../../middleware/auth.js';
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

/** Kebijakan password: min 12 karakter, ada huruf besar, huruf kecil, dan angka. */
export const passwordSchema = z
  .string()
  .min(12, 'Password minimal 12 karakter')
  .max(128)
  .regex(/[a-z]/, 'Password harus mengandung huruf kecil')
  .regex(/[A-Z]/, 'Password harus mengandung huruf besar')
  .regex(/\d/, 'Password harus mengandung angka');

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
// Hash dummy agar waktu respons sama untuk email yang tidak terdaftar (cegah enumerasi akun)
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 12);

const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Terlalu banyak percobaan login dari jaringan ini. Coba lagi nanti.' },
});

authRouter.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(128) }).parse(req.body);
  const u = await one<AdminUserRow>('SELECT * FROM admin_users WHERE lower(email) = ?', email.toLowerCase());

  if (u?.locked_until && new Date(u.locked_until) > new Date()) {
    throw new HttpError(429, 'Akun dikunci sementara karena terlalu banyak percobaan gagal. Coba lagi nanti.');
  }
  const ok = await bcrypt.compare(password, u?.password_hash ?? DUMMY_HASH);
  if (!u || !ok) {
    if (u) {
      const fails = u.failed_logins + 1;
      await run(
        'UPDATE admin_users SET failed_logins = ?, locked_until = ? WHERE id = ?',
        fails >= MAX_FAILED ? 0 : fails,
        fails >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null,
        u.id,
      );
      await audit(req, 'login_failed', email.toLowerCase());
    }
    throw new HttpError(401, 'Email atau password salah');
  }
  if (!u.active) throw new HttpError(401, 'Email atau password salah');

  const now = new Date().toISOString();
  await run('UPDATE admin_users SET last_login = ?, failed_logins = 0, locked_until = NULL WHERE id = ?', now, u.id);
  req.user = { id: u.id, name: u.name, email: u.email, role: u.role, kioskScope: u.kiosk_scope, mustChangePassword: !!u.must_change_password };
  await audit(req, 'login');
  res.cookie(config.cookieName, signToken(u), cookieOptions());
  res.json({ user: serializeUser({ ...u, last_login: now }) });
});

authRouter.post('/logout', requireAuth, async (req, res) => {
  // Naikkan versi token → semua sesi login akun ini (di perangkat mana pun) langsung tidak berlaku
  await run('UPDATE admin_users SET token_version = token_version + 1 WHERE id = ?', req.user!.id);
  await audit(req, 'logout');
  res.clearCookie(config.cookieName, { ...cookieOptions(), maxAge: undefined });
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const u = (await one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', req.user!.id))!;
  res.json(serializeUser(u));
});

authRouter.post('/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = z.object({ currentPassword: z.string().max(128), newPassword: passwordSchema }).parse(req.body);
  const u = (await one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', req.user!.id))!;
  if (!(await bcrypt.compare(currentPassword, u.password_hash))) throw new HttpError(400, 'Password saat ini salah');
  if (await bcrypt.compare(newPassword, u.password_hash)) throw new HttpError(400, 'Password baru harus berbeda');
  await run(
    'UPDATE admin_users SET password_hash = ?, must_change_password = 0, token_version = token_version + 1 WHERE id = ?',
    await bcrypt.hash(newPassword, 12),
    u.id,
  );
  await audit(req, 'change_password');
  // Terbitkan ulang cookie dengan versi token baru
  const fresh = (await one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', u.id))!;
  res.cookie(config.cookieName, signToken(fresh), cookieOptions());
  res.json({ ok: true });
});
