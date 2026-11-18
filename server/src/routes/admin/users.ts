import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { all, one, run } from '../../db.js';
import { createRouter } from '../../lib/router.js';
import { audit } from '../../lib/security.js';
import { HttpError, normalizePhone } from '../../lib/util.js';
import type { AdminUserRow } from '../../types.js';
import { passwordSchema, serializeUser } from './auth.js';

/** Kelola user admin — hanya super admin (dipasang di index.ts). */
export const usersRouter = createRouter();

usersRouter.get('/', async (_req, res) => {
  res.json((await all<AdminUserRow>('SELECT * FROM admin_users ORDER BY role DESC, created_at')).map(serializeUser));
});

const userSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(200),
  phone: z.string().max(20).optional().default(''),
  role: z.enum(['super_admin', 'operator']),
  kioskScope: z.string().regex(/^(all|\d+)$/).default('all'),
  password: passwordSchema.optional(),
  mustChangePassword: z.boolean().default(true),
  active: z.boolean().default(true),
});

function cleanPhone(v: string) {
  if (!v) return '';
  const p = normalizePhone(v);
  if (!p) throw new HttpError(400, 'Nomor HP tidak valid');
  return p;
}

usersRouter.post('/', async (req, res) => {
  const u = userSchema.parse(req.body);
  if (!u.password) throw new HttpError(400, 'Password sementara wajib diisi');
  if (await one('SELECT id FROM admin_users WHERE lower(email) = ?', u.email.toLowerCase())) throw new HttpError(409, 'Email sudah terdaftar');
  const r = await run(
    `INSERT INTO admin_users(name, email, phone, role, kiosk_scope, password_hash, must_change_password, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    u.name,
    u.email.toLowerCase(),
    cleanPhone(u.phone),
    u.role,
    u.kioskScope,
    await bcrypt.hash(u.password, 12),
    u.mustChangePassword,
    u.active,
  );
  await audit(req, 'user_create', u.email, { role: u.role });
  res.status(201).json(serializeUser((await one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', Number(r.rows[0].id)))!));
});

usersRouter.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const cur = await one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', id);
  if (!cur) throw new HttpError(404, 'User tidak ditemukan');
  const u = userSchema.parse(req.body);
  if (id === req.user!.id && (!u.active || u.role !== 'super_admin')) throw new HttpError(400, 'Anda tidak bisa menonaktifkan atau menurunkan role akun sendiri');
  if (await one('SELECT id FROM admin_users WHERE lower(email) = ? AND id != ?', u.email.toLowerCase(), id)) throw new HttpError(409, 'Email sudah dipakai user lain');
  // Perubahan role / status / password mencabut semua sesi login user tersebut
  const revoke = cur.role !== u.role || !!cur.active !== u.active || !!u.password || cur.kiosk_scope !== u.kioskScope;
  await run(
    `UPDATE admin_users SET name = ?, email = ?, phone = ?, role = ?, kiosk_scope = ?, active = ?, must_change_password = ?,
       token_version = token_version + ? WHERE id = ?`,
    u.name,
    u.email.toLowerCase(),
    cleanPhone(u.phone),
    u.role,
    u.kioskScope,
    u.active,
    u.mustChangePassword,
    revoke ? 1 : 0,
    id,
  );
  if (u.password) await run('UPDATE admin_users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?', await bcrypt.hash(u.password, 12), id);
  await audit(req, 'user_update', u.email, { role: u.role, active: u.active, passwordReset: !!u.password });
  res.json(serializeUser((await one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', id))!));
});

usersRouter.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user!.id) throw new HttpError(400, 'Tidak bisa menghapus akun sendiri');
  const u = await one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', id);
  await run('DELETE FROM admin_users WHERE id = ?', id);
  await audit(req, 'user_delete', u?.email);
  res.json({ ok: true });
});
