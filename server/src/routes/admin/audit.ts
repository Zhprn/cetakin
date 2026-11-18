import { all } from '../../db.js';
import { createRouter } from '../../lib/router.js';

/** Riwayat aktivitas admin (login, ekspor, ubah tarif, blokir, cetak ulang, dll.) — hanya super admin. */
export const auditRouter = createRouter();

auditRouter.get('/', async (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const rows = await all<{ id: number; admin_email: string | null; action: string; target: string | null; ip: string | null; created_at: string }>(
    'SELECT id, admin_email, action, target, ip, created_at FROM audit_log ORDER BY created_at DESC LIMIT ?',
    limit,
  );
  res.json(rows.map((r) => ({ id: r.id, email: r.admin_email, action: r.action, target: r.target, ip: r.ip, createdAt: r.created_at })));
});
