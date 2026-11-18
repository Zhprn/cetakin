import type { Request } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { all, nowIso, one, run } from '../db.js';
import { calculateQuote, getTariff } from '../lib/pricing.js';
import { createRouter } from '../lib/router.js';
import { kioskKeyFrom, kioskOwnsSession, requireKiosk, sessionIdFrom, verifyKioskKey } from '../lib/security.js';
import { addSeconds, HttpError, maskPhone, normalizePhone, randomToken, uuid } from '../lib/util.js';
import { emitTo, rooms } from '../realtime.js';
import { cancelOrder, cancelSession, createOrderFromSession, getOrder, orderDTO, regenerateQris, serializeKiosk } from '../services/orders.js';
import type { CustomerRow, DocumentRow, KioskRow, OrderRow, SessionRow } from '../types.js';

/** Semua endpoint di sini hanya untuk layar kiosk yang sudah dipasangkan (header X-Kiosk-Key). */
export const kioskRouter = createRouter();

export function serializeDocument(d: DocumentRow) {
  return {
    id: d.id,
    name: d.original_name,
    shortCode: d.short_code,
    kind: d.kind,
    mime: d.mime,
    size: d.size,
    pages: d.pages,
    hasPreview: !!d.preview_path && !d.deleted,
    submitted: !!d.submitted,
  };
}

export async function serializeSession(s: SessionRow) {
  const k = (await one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', s.kiosk_id))!;
  const docs = await all<DocumentRow>('SELECT * FROM documents WHERE session_id = ? AND deleted = 0 ORDER BY created_at', s.id);
  const order = await one<OrderRow>("SELECT * FROM orders WHERE session_id = ? AND status != 'cancelled' ORDER BY created_at DESC LIMIT 1", s.id);
  return {
    id: s.id,
    token: s.token,
    status: s.status,
    phoneMasked: maskPhone(s.phone),
    kiosk: { code: k.code, name: k.name, letter: k.letter },
    uploadUrl: `${config.publicUrl}/k/${s.token}`,
    shortUrl: `${config.publicUrl.replace(/^https?:\/\//, '')}/k/…`,
    createdAt: s.created_at,
    expiresAt: s.expires_at,
    documents: docs.map(serializeDocument),
    order: order ? await orderDTO(order) : null,
  };
}

const getSessionById = (id: string) => one<SessionRow>('SELECT * FROM sessions WHERE id = ?', id);

async function kioskOwnsOrder(req: Request, id: string) {
  const o = await getOrder(String(id).slice(0, 20));
  if (!o) throw new HttpError(404, 'Order tidak ditemukan');
  if (config.kioskRequireKey) {
    const k = await one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', o.kiosk_id);
    if (!k || !verifyKioskKey(k, kioskKeyFrom(req))) throw new HttpError(404, 'Order tidak ditemukan');
  } else if (!o.session_id || sessionIdFrom(req) !== o.session_id) {
    // Tanpa kunci perangkat: hanya layar yang memegang ID sesi order ini (UUID acak) yang boleh mengaksesnya
    throw new HttpError(404, 'Order tidak ditemukan');
  }
  return o;
}

/** Info kiosk + tarif untuk Layar Awal (juga dipakai untuk verifikasi pemasangan perangkat) */
kioskRouter.get('/kiosks/:code', requireKiosk, async (req, res) => {
  const k = req.kiosk!;
  const t = await getTariff(k.id);
  res.json({
    kiosk: serializeKiosk(k),
    tariff: { bw: t.bw, color: t.color, serviceFee: t.serviceFee, minTransaction: t.minTransaction, rounding: t.rounding },
    maxFileSizeMb: config.maxFileSize / 1024 / 1024,
    qrisNmid: config.qrisNmid,
  });
});

kioskRouter.post('/kiosks/:code/quote', requireKiosk, async (req, res) => {
  const body = z.object({ bwPages: z.number().int().min(0).max(5000), colorPages: z.number().int().min(0).max(5000) }).parse(req.body);
  res.json(await calculateQuote(body.bwPages, body.colorPages, { kioskId: req.kiosk!.id }));
});

/** Langkah "No HP": membuat sesi upload & QR */
kioskRouter.post('/kiosks/:code/sessions', requireKiosk, async (req, res) => {
  const k = req.kiosk!;
  if (!k.active) throw new HttpError(400, 'Kiosk sedang nonaktif');
  if (k.printer_status !== 'online') throw new HttpError(503, 'Printer sedang tidak tersedia. Silakan hubungi petugas.', 'PRINTER_UNAVAILABLE');
  const phone = normalizePhone(String(req.body?.phone ?? ''));
  if (!phone) throw new HttpError(400, 'Nomor HP tidak valid. Contoh: 0812 3456 4471');
  const c = await one<CustomerRow>('SELECT * FROM customers WHERE phone = ?', phone);
  if (c?.blocked) throw new HttpError(403, 'Nomor ini diblokir. Silakan hubungi petugas.', 'BLOCKED');

  // Satu sesi aktif per kiosk: sesi lama yang belum dibayar dibatalkan
  for (const old of await all<SessionRow>("SELECT * FROM sessions WHERE kiosk_id = ? AND status IN ('waiting_upload','uploaded','ordered')", k.id)) {
    await cancelSession(old.id);
  }

  const id = uuid();
  const now = new Date();
  await run(
    'INSERT INTO sessions(id, token, kiosk_id, phone, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id,
    randomToken(24),
    k.id,
    phone,
    'waiting_upload',
    now.toISOString(),
    addSeconds(now, config.uploadSessionTtl).toISOString(),
  );
  res.status(201).json(await serializeSession((await getSessionById(id))!));
});

kioskRouter.get('/sessions/:id', async (req, res) => {
  res.json(await serializeSession(await kioskOwnsSession(req, req.params.id)));
});

/** Perpanjang / perbarui QR upload */
kioskRouter.post('/sessions/:id/extend', async (req, res) => {
  const s = await kioskOwnsSession(req, req.params.id);
  if (!['waiting_upload', 'uploaded', 'expired'].includes(s.status)) throw new HttpError(400, 'Sesi tidak aktif');
  const left = (await one<{ n: number }>('SELECT COUNT(*) n FROM documents WHERE session_id = ? AND deleted = 0', s.id))!.n;
  await run(
    'UPDATE sessions SET expires_at = ?, status = ? WHERE id = ?',
    addSeconds(new Date(), config.uploadSessionTtl).toISOString(),
    left ? 'uploaded' : 'waiting_upload',
    s.id,
  );
  const dto = await serializeSession((await getSessionById(s.id))!);
  emitTo(rooms.session(s.id), 'session:updated', dto);
  res.json(dto);
});

kioskRouter.post('/sessions/:id/cancel', async (req, res) => {
  await cancelSession((await kioskOwnsSession(req, req.params.id)).id);
  res.json({ ok: true });
});

/** Kembali dari Pilih cetak ke QR untuk tambah dokumen */
kioskRouter.post('/sessions/:id/reopen', async (req, res) => {
  const s = await kioskOwnsSession(req, req.params.id);
  if (['completed', 'cancelled', 'expired'].includes(s.status)) throw new HttpError(400, 'Sesi sudah berakhir');
  const paid = await one("SELECT 1 FROM orders WHERE session_id = ? AND status NOT IN ('pending_payment','cancelled','expired')", s.id);
  if (paid) throw new HttpError(400, 'Sesi sudah dibayar');
  await run("UPDATE sessions SET status = 'uploaded', expires_at = ? WHERE id = ?", addSeconds(new Date(), config.uploadSessionTtl).toISOString(), s.id);
  await run("UPDATE orders SET status = 'cancelled' WHERE session_id = ? AND status = 'pending_payment'", s.id);
  const dto = await serializeSession((await getSessionById(s.id))!);
  emitTo(rooms.session(s.id), 'session:updated', dto);
  res.json(dto);
});

/** "Lihat Tagihan": membuat order + QRIS */
kioskRouter.post('/sessions/:id/order', async (req, res) => {
  const s = await kioskOwnsSession(req, req.params.id);
  if (!['uploaded', 'ordered'].includes(s.status)) throw new HttpError(400, 'Sesi tidak dalam tahap pemilihan cetak');
  const body = z
    .object({
      selection: z
        .array(z.object({ docId: z.string().uuid(), page: z.number().int().min(1).max(10000), mode: z.enum(['bw', 'color', 'skip']) }))
        .max(config.maxPagesPerSession + 50),
    })
    .parse(req.body);
  const order = await createOrderFromSession(s, body.selection);
  res.status(201).json(await orderDTO(order));
});

kioskRouter.get('/orders/:id', async (req, res) => {
  res.json(await orderDTO(await kioskOwnsOrder(req, req.params.id)));
});

kioskRouter.post('/orders/:id/cancel', async (req, res) => {
  const o = await cancelOrder(await kioskOwnsOrder(req, req.params.id));
  if (o.session_id) await run("UPDATE sessions SET status = 'uploaded' WHERE id = ?", o.session_id);
  res.json(await orderDTO(o));
});

kioskRouter.post('/orders/:id/regenerate', async (req, res) => {
  res.json(await orderDTO(await regenerateQris(await kioskOwnsOrder(req, req.params.id))));
});

/** Heartbeat dari kiosk / mini-PC */
kioskRouter.post('/kiosks/:code/heartbeat', requireKiosk, async (req, res) => {
  await run('UPDATE kiosks SET last_heartbeat = ? WHERE id = ?', nowIso(), req.kiosk!.id);
  res.json({ ok: true });
});
