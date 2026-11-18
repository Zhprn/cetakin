import { z } from 'zod';
import { all, getSetting, nowIso, one, run, setSetting } from '../../db.js';
import { calculateQuote, DEFAULT_TARIFF, getTariff, promoStatus } from '../../lib/pricing.js';
import { createRouter } from '../../lib/router.js';
import { HttpError, rupiah } from '../../lib/util.js';
import { requireSuperAdmin } from '../../middleware/auth.js';
import { emitTo } from '../../realtime.js';
import type { PromoRow, TariffSettings } from '../../types.js';

export const tariffRouter = createRouter();

function serializePromo(p: PromoRow) {
  return {
    id: p.id,
    name: p.name,
    appliesTo: p.applies_to,
    discountType: p.discount_type,
    discountValue: p.discount_value,
    days: p.days.split(',').filter(Boolean).map(Number),
    startTime: p.start_time,
    endTime: p.end_time,
    startDate: p.start_date,
    endDate: p.end_date,
    enabled: !!p.enabled,
    status: promoStatus(p),
  };
}

tariffRouter.get('/', (_req, res) => {
  res.json({
    current: getSetting<TariffSettings>('tariff', DEFAULT_TARIFF),
    scheduled: getSetting<TariffSettings | null>('tariff_scheduled', null),
    effective: getTariff(),
    promos: all<PromoRow>('SELECT * FROM promos ORDER BY created_at DESC').map(serializePromo),
    history: all<{ id: number; created_at: string; change: string; changed_by: string }>(
      'SELECT * FROM tariff_history ORDER BY created_at DESC LIMIT 20',
    ).map((h) => ({ id: h.id, date: h.created_at, change: h.change, by: h.changed_by })),
  });
});

const tariffSchema = z.object({
  bw: z.object({ price: z.number().int().min(0), active: z.boolean(), description: z.string().max(80) }),
  color: z.object({ price: z.number().int().min(0), active: z.boolean(), description: z.string().max(80) }),
  serviceFee: z.number().int().min(0),
  minTransaction: z.number().int().min(0),
  rounding: z.union([z.literal(0), z.literal(100), z.literal(500), z.literal(1000)]),
  appliesTo: z.union([z.literal('all'), z.array(z.number().int())]),
  effectiveFrom: z.string().nullable(),
});

tariffRouter.put('/', requireSuperAdmin, (req, res) => {
  const next = tariffSchema.parse(req.body);
  if (!next.bw.active && !next.color.active) throw new HttpError(400, 'Minimal satu jenis cetak harus aktif');
  const cur = getSetting<TariffSettings>('tariff', DEFAULT_TARIFF);

  const changes: string[] = [];
  if (cur.bw.price !== next.bw.price) changes.push(`B/W A4 ${rupiah(cur.bw.price).slice(3)} → ${rupiah(next.bw.price).slice(3)}`);
  if (cur.color.price !== next.color.price) changes.push(`Warna A4 ${rupiah(cur.color.price).slice(3)} → ${rupiah(next.color.price).slice(3)}`);
  if (cur.serviceFee !== next.serviceFee) changes.push(`Biaya layanan ${rupiah(cur.serviceFee).slice(3)} → ${rupiah(next.serviceFee).slice(3)}`);
  if (cur.minTransaction !== next.minTransaction) changes.push(`Minimum ${rupiah(cur.minTransaction).slice(3)} → ${rupiah(next.minTransaction).slice(3)}`);
  if (cur.rounding !== next.rounding) changes.push(`Pembulatan ${cur.rounding} → ${next.rounding}`);
  if (cur.bw.active !== next.bw.active) changes.push(`B/W ${next.bw.active ? 'diaktifkan' : 'dinonaktifkan'}`);
  if (cur.color.active !== next.color.active) changes.push(`Warna ${next.color.active ? 'diaktifkan' : 'dinonaktifkan'}`);

  const scheduled = next.effectiveFrom && new Date(next.effectiveFrom) > new Date();
  if (scheduled) {
    setSetting('tariff_scheduled', next);
  } else {
    setSetting('tariff', { ...next, effectiveFrom: next.effectiveFrom ?? nowIso() });
    setSetting('tariff_scheduled', null);
  }
  if (changes.length) {
    run(
      'INSERT INTO tariff_history(created_at, change, changed_by) VALUES (?, ?, ?)',
      nowIso(),
      changes.join(', ') + (scheduled ? ` (berlaku ${new Date(next.effectiveFrom!).toLocaleString('id-ID')})` : ''),
      req.user!.name,
    );
  }
  emitTo('admin', 'tariff:updated', {});
  res.json({ ok: true, scheduled: !!scheduled });
});

/** Simulasi harga sebelum disimpan */
tariffRouter.post('/simulate', (req, res) => {
  const body = z.object({ bwPages: z.number().int().min(0), colorPages: z.number().int().min(0), tariff: tariffSchema.optional() }).parse(req.body);
  res.json(calculateQuote(body.bwPages, body.colorPages, { tariff: body.tariff, withPromos: false }));
});

const promoSchema = z.object({
  name: z.string().min(1).max(60),
  appliesTo: z.enum(['bw', 'color', 'all']),
  discountType: z.enum(['percent', 'per_page']),
  discountValue: z.number().int().min(1),
  days: z.array(z.number().int().min(0).max(6)),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  enabled: z.boolean(),
});

tariffRouter.post('/promos', requireSuperAdmin, (req, res) => {
  const p = promoSchema.parse(req.body);
  if (p.discountType === 'percent' && p.discountValue > 100) throw new HttpError(400, 'Potongan persen maksimal 100%');
  const r = run(
    `INSERT INTO promos(name, applies_to, discount_type, discount_value, days, start_time, end_time, start_date, end_date, enabled)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    p.name,
    p.appliesTo,
    p.discountType,
    p.discountValue,
    p.days.join(','),
    p.startTime,
    p.endTime,
    p.startDate,
    p.endDate,
    p.enabled,
  );
  res.status(201).json(serializePromo(one<PromoRow>('SELECT * FROM promos WHERE id = ?', Number(r.lastInsertRowid))!));
});

tariffRouter.put('/promos/:id', requireSuperAdmin, (req, res) => {
  const p = promoSchema.parse(req.body);
  run(
    `UPDATE promos SET name = ?, applies_to = ?, discount_type = ?, discount_value = ?, days = ?, start_time = ?, end_time = ?,
       start_date = ?, end_date = ?, enabled = ? WHERE id = ?`,
    p.name,
    p.appliesTo,
    p.discountType,
    p.discountValue,
    p.days.join(','),
    p.startTime,
    p.endTime,
    p.startDate,
    p.endDate,
    p.enabled,
    Number(req.params.id),
  );
  const row = one<PromoRow>('SELECT * FROM promos WHERE id = ?', Number(req.params.id));
  if (!row) throw new HttpError(404, 'Promo tidak ditemukan');
  res.json(serializePromo(row));
});

tariffRouter.delete('/promos/:id', requireSuperAdmin, (req, res) => {
  run('DELETE FROM promos WHERE id = ?', Number(req.params.id));
  res.json({ ok: true });
});
