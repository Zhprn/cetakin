import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { all, one, run } from '../../db.js';
import { createRouter } from '../../lib/router.js';
import { HttpError, normalizePhone } from '../../lib/util.js';
import type { AdminUserRow } from '../../types.js';
import { serializeUser } from './auth.js';

export const usersRouter = createRouter();

usersRouter.get('/', (_req, res) => {
  res.json(all<AdminUserRow>('SELECT * FROM admin_users ORDER BY role DESC, created_at').map(serializeUser));
});

const userSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email(),
  phone: z.string().optional().default(''),
  role: z.enum(['super_admin', 'operator']),
  kioskScope: z.string().default('all'),
  password: z.string().min(8, 'Password minimal 8 karakter').optional(),
  mustChangePassword: z.boolean().default(true),
  active: z.boolean().default(true),
});

usersRouter.post('/', async (req, res) => {
  const u = userSchema.parse(req.body);
  if (!u.password) throw new HttpError(400, 'Password sementara wajib diisi');
  if (one('SELECT id FROM admin_users WHERE lower(email) = ?', u.email.toLowerCase())) throw new HttpError(409, 'Email sudah terdaftar');
  const phone = u.phone ? normalizePhone(u.phone) : '';
  if (u.phone && !phone) throw new HttpError(400, 'Nomor HP tidak valid');
  const r = run(
    `INSERT INTO admin_users(name, email, phone, role, kiosk_scope, password_hash, must_change_password, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    u.name,
    u.email.toLowerCase(),
    phone ?? '',
    u.role,
    u.kioskScope,
    await bcrypt.hash(u.password, 10),
    u.mustChangePassword,
    u.active,
  );
  res.status(201).json(serializeUser(one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', Number(r.lastInsertRowid))!));
});

usersRouter.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const cur = one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', id);
  if (!cur) throw new HttpError(404, 'User tidak ditemukan');
  const u = userSchema.parse(req.body);
  if (id === req.user!.id && (!u.active || u.role !== 'super_admin')) throw new HttpError(400, 'Anda tidak bisa menonaktifkan atau menurunkan role akun sendiri');
  const dup = one<AdminUserRow>('SELECT * FROM admin_users WHERE lower(email) = ? AND id != ?', u.email.toLowerCase(), id);
  if (dup) throw new HttpError(409, 'Email sudah dipakai user lain');
  const phone = u.phone ? normalizePhone(u.phone) : '';
  if (u.phone && !phone) throw new HttpError(400, 'Nomor HP tidak valid');
  run(
    'UPDATE admin_users SET name = ?, email = ?, phone = ?, role = ?, kiosk_scope = ?, active = ?, must_change_password = ? WHERE id = ?',
    u.name,
    u.email.toLowerCase(),
    phone ?? '',
    u.role,
    u.kioskScope,
    u.active,
    u.mustChangePassword,
    id,
  );
  if (u.password) run('UPDATE admin_users SET password_hash = ? WHERE id = ?', await bcrypt.hash(u.password, 10), id);
  res.json(serializeUser(one<AdminUserRow>('SELECT * FROM admin_users WHERE id = ?', id)!));
});

usersRouter.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user!.id) throw new HttpError(400, 'Tidak bisa menghapus akun sendiri');
  run('DELETE FROM admin_users WHERE id = ?', id);
  res.json({ ok: true });
});
