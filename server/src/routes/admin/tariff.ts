import { z } from 'zod';
import { all, getSetting, nowIso, one, run, setSetting, tx } from '../../db.js';
import { calculateQuote, DEFAULT_TARIFF, getTariff, promoStatus } from '../../lib/pricing.js';
import { createRouter } from '../../lib/router.js';
import { audit } from '../../lib/security.js';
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

tariffRouter.get('/', async (_req, res) => {
  res.json({
    current: await getSetting<TariffSettings>('tariff', DEFAULT_TARIFF),
    scheduled: await getSetting<TariffSettings | null>('tariff_scheduled', null),
    effective: await getTariff(),
    promos: (await all<PromoRow>('SELECT * FROM promos ORDER BY created_at DESC')).map(serializePromo),
    history: (await all<{ id: number; created_at: string; change: string; changed_by: string }>('SELECT * FROM tariff_history ORDER BY created_at DESC LIMIT 20')).map(
      (h) => ({ id: h.id, date: h.created_at, change: h.change, by: h.changed_by }),
    ),
  });
});

const item = z.object({ price: z.number().int().min(0).max(1_000_000), active: z.boolean(), description: z.string().max(80) });
const tariffSchema = z.object({
  bw: item,
  color: item,
  serviceFee: z.number().int().min(0).max(1_000_000),
  minTransaction: z.number().int().min(0).max(10_000_000),
  rounding: z.union([z.literal(0), z.literal(100), z.literal(500), z.literal(1000)]),
  appliesTo: z.union([z.literal('all'), z.array(z.number().int()).max(100)]),
  effectiveFrom: z.string().datetime().nullable(),
});

const n = (v: number) => rupiah(v).slice(3);

tariffRouter.put('/', requireSuperAdmin, async (req, res) => {
  const next = tariffSchema.parse(req.body);
  if (!next.bw.active && !next.color.active) throw new HttpError(400, 'Minimal satu jenis cetak harus aktif');
  const cur = await getSetting<TariffSettings>('tariff', DEFAULT_TARIFF);

  const changes: string[] = [];
  if (cur.bw.price !== next.bw.price) changes.push(`B/W A4 ${n(cur.bw.price)} → ${n(next.bw.price)}`);
  if (cur.color.price !== next.color.price) changes.push(`Warna A4 ${n(cur.color.price)} → ${n(next.color.price)}`);
  if (cur.serviceFee !== next.serviceFee) changes.push(`Biaya layanan ${n(cur.serviceFee)} → ${n(next.serviceFee)}`);
  if (cur.minTransaction !== next.minTransaction) changes.push(`Minimum ${n(cur.minTransaction)} → ${n(next.minTransaction)}`);
  if (cur.rounding !== next.rounding) changes.push(`Pembulatan ${cur.rounding} → ${next.rounding}`);
  if (cur.bw.active !== next.bw.active) changes.push(`B/W ${next.bw.active ? 'diaktifkan' : 'dinonaktifkan'}`);
  if (cur.color.active !== next.color.active) changes.push(`Warna ${next.color.active ? 'diaktifkan' : 'dinonaktifkan'}`);

  const scheduled = !!next.effectiveFrom && new Date(next.effectiveFrom) > new Date();
  await tx(async () => {
    if (scheduled) await setSetting('tariff_scheduled', next);
    else {
      await setSetting('tariff', { ...next, effectiveFrom: next.effectiveFrom ?? nowIso() });
      await setSetting('tariff_scheduled', null);
    }
    if (changes.length)
      await run(
        'INSERT INTO tariff_history(created_at, change, changed_by) VALUES (?, ?, ?)',
        nowIso(),
        changes.join(', ') + (scheduled ? ` (berlaku ${new Date(next.effectiveFrom!).toLocaleString('id-ID')})` : ''),
        req.user!.name,
      );
  });
  await audit(req, 'tariff_update', undefined, { changes, scheduled });
  emitTo('admin', 'tariff:updated', {});
  res.json({ ok: true, scheduled });
});

/** Simulasi harga sebelum disimpan */
tariffRouter.post('/simulate', async (req, res) => {
  const body = z
    .object({ bwPages: z.number().int().min(0).max(5000), colorPages: z.number().int().min(0).max(5000), tariff: tariffSchema.optional() })
    .parse(req.body);
  res.json(await calculateQuote(body.bwPages, body.colorPages, { tariff: body.tariff, withPromos: false }));
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable();
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const promoSchema = z.object({
  name: z.string().trim().min(1).max(60),
  appliesTo: z.enum(['bw', 'color', 'all']),
  discountType: z.enum(['percent', 'per_page']),
  discountValue: z.number().int().min(1).max(1_000_000),
  days: z.array(z.number().int().min(0).max(6)).max(7),
  startTime: hhmm,
  endTime: hhmm,
  startDate: ymd,
  endDate: ymd,
  enabled: z.boolean(),
});

function promoParams(p: z.infer<typeof promoSchema>) {
  if (p.discountType === 'percent' && p.discountValue > 100) throw new HttpError(400, 'Potongan persen maksimal 100%');
  return [p.name, p.appliesTo, p.discountType, p.discountValue, [...new Set(p.days)].join(','), p.startTime, p.endTime, p.startDate, p.endDate, p.enabled] as const;
}

tariffRouter.post('/promos', requireSuperAdmin, async (req, res) => {
  const p = promoSchema.parse(req.body);
  const r = await run(
    `INSERT INTO promos(name, applies_to, discount_type, discount_value, days, start_time, end_time, start_date, end_date, enabled)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    ...promoParams(p),
  );
  await audit(req, 'promo_create', p.name);
  res.status(201).json(serializePromo((await one<PromoRow>('SELECT * FROM promos WHERE id = ?', Number(r.rows[0].id)))!));
});

tariffRouter.put('/promos/:id', requireSuperAdmin, async (req, res) => {
  const p = promoSchema.parse(req.body);
  const id = Number(req.params.id);
  const r = await run(
    `UPDATE promos SET name = ?, applies_to = ?, discount_type = ?, discount_value = ?, days = ?, start_time = ?, end_time = ?,
       start_date = ?, end_date = ?, enabled = ? WHERE id = ?`,
    ...promoParams(p),
    id,
  );
  if (!r.changes) throw new HttpError(404, 'Promo tidak ditemukan');
  await audit(req, 'promo_update', p.name);
  res.json(serializePromo((await one<PromoRow>('SELECT * FROM promos WHERE id = ?', id))!));
});

tariffRouter.delete('/promos/:id', requireSuperAdmin, async (req, res) => {
  await run('DELETE FROM promos WHERE id = ?', Number(req.params.id));
  await audit(req, 'promo_delete', req.params.id);
  res.json({ ok: true });
});
