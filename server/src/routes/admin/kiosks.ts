import { z } from 'zod';
import { all, one, run } from '../../db.js';
import { createRouter } from '../../lib/router.js';
import { audit, hashKioskKey, newKioskKey } from '../../lib/security.js';
import { HttpError } from '../../lib/util.js';
import { requireSuperAdmin, scopedKioskId } from '../../middleware/auth.js';
import { broadcastKiosk, resumePausedOrders, serializeKiosk } from '../../services/orders.js';
import type { KioskRow } from '../../types.js';

export const kiosksRouter = createRouter();

kiosksRouter.get('/', async (req, res) => {
  const scope = scopedKioskId(req);
  const rows = scope === null ? await all<KioskRow>('SELECT * FROM kiosks ORDER BY letter') : await all<KioskRow>('SELECT * FROM kiosks WHERE id = ?', scope);
  res.json(rows.map(serializeKiosk));
});

const kioskSchema = z.object({
  code: z.string().regex(/^[A-Z0-9-]{3,20}$/, 'Kode hanya huruf besar, angka, dan tanda -'),
  letter: z.string().regex(/^[A-Za-z0-9]{1,2}$/),
  name: z.string().trim().min(1).max(60),
  location: z.string().max(120).default(''),
  theme: z.enum(['dark', 'light']),
  active: z.boolean().default(true),
});

kiosksRouter.post('/', requireSuperAdmin, async (req, res) => {
  const k = kioskSchema.parse(req.body);
  if (await one('SELECT id FROM kiosks WHERE code = ?', k.code)) throw new HttpError(409, 'Kode kiosk sudah dipakai');
  const r = await run(
    // Kertas mulai 0/0; terisi saat petugas pertama kali "Tambah kertas"
    'INSERT INTO kiosks(code, letter, name, location, theme, paper_capacity, paper_sheets, active) VALUES (?, ?, ?, ?, ?, 0, 0, ?) RETURNING id',
    k.code,
    k.letter.toUpperCase(),
    k.name,
    k.location,
    k.theme,
    k.active,
  );
  await audit(req, 'kiosk_create', k.code);
  res.status(201).json(serializeKiosk((await one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', Number(r.rows[0].id)))!));
});

kiosksRouter.put('/:id', requireSuperAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const k = kioskSchema.parse(req.body);
  if (await one('SELECT id FROM kiosks WHERE code = ? AND id != ?', k.code, id)) throw new HttpError(409, 'Kode kiosk sudah dipakai');
  const r = await run(
    'UPDATE kiosks SET code = ?, letter = ?, name = ?, location = ?, theme = ?, active = ? WHERE id = ?',
    k.code,
    k.letter.toUpperCase(),
    k.name,
    k.location,
    k.theme,
    k.active,
    id,
  );
  if (!r.changes) throw new HttpError(404, 'Kiosk tidak ditemukan');
  await audit(req, 'kiosk_update', k.code);
  await broadcastKiosk(id);
  res.json(serializeKiosk((await one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', id))!));
});

/**
 * Buat (atau ganti) kunci perangkat kiosk. Kunci hanya ditampilkan SEKALI di respons ini;
 * database hanya menyimpan HMAC-nya. Mengganti kunci otomatis memutus layar lama.
 */
kiosksRouter.post('/:id/device-key', requireSuperAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const k = await one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', id);
  if (!k) throw new HttpError(404, 'Kiosk tidak ditemukan');
  const key = newKioskKey();
  await run('UPDATE kiosks SET device_key_hash = ? WHERE id = ?', hashKioskKey(key), id);
  await audit(req, 'kiosk_device_key', k.code);
  res.json({ code: k.code, key });
});

/** Operasional printer: isi kertas/tinta, ubah status (online/pause/offline), recovery error */
kiosksRouter.post('/:id/maintenance', async (req, res) => {
  const id = Number(req.params.id);
  const scope = scopedKioskId(req);
  if (scope !== null && scope !== id) throw new HttpError(403, 'Anda hanya dapat mengelola kiosk Anda');
  const body = z
    .object({
      addPaper: z.number().int().min(1).max(10000).optional(),
      refillBlack: z.boolean().optional(),
      refillColor: z.boolean().optional(),
      status: z.enum(['online', 'offline', 'paused']).optional(),
    })
    .parse(req.body);
  const k = await one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', id);
  if (!k) throw new HttpError(404, 'Kiosk tidak ditemukan');
  // Sisa + tambahan menjadi kapasitas baru (10 sisa + 300 → 310/310). Postgres membaca nilai lama di kedua SET.
  if (body.addPaper) await run('UPDATE kiosks SET paper_sheets = paper_sheets + ?, paper_capacity = paper_sheets + ? WHERE id = ?', body.addPaper, body.addPaper, id);
  if (body.refillBlack) await run('UPDATE kiosks SET ink_black_pct = 100 WHERE id = ?', id);
  if (body.refillColor) await run('UPDATE kiosks SET ink_color_pct = 100 WHERE id = ?', id);
  if (body.status) await run('UPDATE kiosks SET printer_status = ?, printer_message = NULL WHERE id = ?', body.status, id);
  await audit(req, 'kiosk_maintenance', k.code, body);
  await broadcastKiosk(id);
  const after = (await one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', id))!;
  if (after.printer_status === 'online') await resumePausedOrders(id);
  res.json(serializeKiosk(after));
});
