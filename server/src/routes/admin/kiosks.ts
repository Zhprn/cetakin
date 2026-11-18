import { z } from 'zod';
import { all, one, run } from '../../db.js';
import { createRouter } from '../../lib/router.js';
import { HttpError } from '../../lib/util.js';
import { requireSuperAdmin } from '../../middleware/auth.js';
import { broadcastKiosk, resumePausedOrders, serializeKiosk } from '../../services/orders.js';
import type { KioskRow } from '../../types.js';

export const kiosksRouter = createRouter();

kiosksRouter.get('/', (_req, res) => {
  res.json(all<KioskRow>('SELECT * FROM kiosks ORDER BY letter').map(serializeKiosk));
});

const kioskSchema = z.object({
  code: z.string().regex(/^[A-Z0-9-]{3,20}$/, 'Kode hanya huruf besar, angka, dan tanda -'),
  letter: z.string().min(1).max(2),
  name: z.string().min(1).max(60),
  location: z.string().max(120).default(''),
  theme: z.enum(['dark', 'light']),
  paperCapacity: z.number().int().min(1).default(500),
  active: z.boolean().default(true),
});

kiosksRouter.post('/', requireSuperAdmin, (req, res) => {
  const k = kioskSchema.parse(req.body);
  if (one('SELECT id FROM kiosks WHERE code = ?', k.code)) throw new HttpError(409, 'Kode kiosk sudah dipakai');
  const r = run(
    'INSERT INTO kiosks(code, letter, name, location, theme, paper_capacity, paper_sheets, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    k.code,
    k.letter.toUpperCase(),
    k.name,
    k.location,
    k.theme,
    k.paperCapacity,
    k.paperCapacity,
    k.active,
  );
  res.status(201).json(serializeKiosk(one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', Number(r.lastInsertRowid))!));
});

kiosksRouter.put('/:id', requireSuperAdmin, (req, res) => {
  const id = Number(req.params.id);
  const k = kioskSchema.parse(req.body);
  run(
    'UPDATE kiosks SET code = ?, letter = ?, name = ?, location = ?, theme = ?, paper_capacity = ?, active = ? WHERE id = ?',
    k.code,
    k.letter.toUpperCase(),
    k.name,
    k.location,
    k.theme,
    k.paperCapacity,
    k.active,
    id,
  );
  broadcastKiosk(id);
  res.json(serializeKiosk(one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', id)!));
});

/** Operasional printer: isi kertas/tinta, ubah status (online/pause/offline), recovery error */
kiosksRouter.post('/:id/maintenance', (req, res) => {
  const id = Number(req.params.id);
  const body = z
    .object({
      refillPaper: z.boolean().optional(),
      refillBlack: z.boolean().optional(),
      refillColor: z.boolean().optional(),
      status: z.enum(['online', 'offline', 'paused']).optional(),
    })
    .parse(req.body);
  const k = one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', id);
  if (!k) throw new HttpError(404, 'Kiosk tidak ditemukan');
  if (body.refillPaper) run('UPDATE kiosks SET paper_sheets = paper_capacity WHERE id = ?', id);
  if (body.refillBlack) run('UPDATE kiosks SET ink_black_pct = 100 WHERE id = ?', id);
  if (body.refillColor) run('UPDATE kiosks SET ink_color_pct = 100 WHERE id = ?', id);
  if (body.status) run('UPDATE kiosks SET printer_status = ?, printer_message = NULL WHERE id = ?', body.status, id);
  broadcastKiosk(id);
  const after = one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', id)!;
  if (after.printer_status === 'online') resumePausedOrders(id);
  res.json(serializeKiosk(after));
});
