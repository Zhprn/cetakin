import { createRouter } from '../lib/router.js';
import { z } from 'zod';
import { config } from '../config.js';
import { all, nowIso, one, run } from '../db.js';
import { calculateQuote, getTariff } from '../lib/pricing.js';
import { addSeconds, HttpError, maskPhone, normalizePhone, randomToken, uuid } from '../lib/util.js';
import { emitTo, rooms } from '../realtime.js';
import {
  cancelOrder,
  cancelSession,
  createOrderFromSession,
  getOrder,
  regenerateQris,
  serializeKiosk,
  serializeOrder,
} from '../services/orders.js';
import type { CustomerRow, DocumentRow, KioskRow, OrderRow, SessionRow } from '../types.js';

export const kioskRouter = createRouter();

function getKioskByCode(code: string) {
  const k = one<KioskRow>('SELECT * FROM kiosks WHERE code = ?', code);
  if (!k) throw new HttpError(404, 'Kiosk tidak ditemukan');
  return k;
}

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

export function serializeSession(s: SessionRow) {
  const k = one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', s.kiosk_id)!;
  const docs = all<DocumentRow>('SELECT * FROM documents WHERE session_id = ? AND deleted = 0 ORDER BY created_at', s.id);
  const order = one<OrderRow>(
    "SELECT * FROM orders WHERE session_id = ? AND status != 'cancelled' ORDER BY created_at DESC LIMIT 1",
    s.id,
  );
  return {
    id: s.id,
    token: s.token,
    status: s.status,
    phoneMasked: maskPhone(s.phone),
    kiosk: { code: k.code, name: k.name, letter: k.letter },
    uploadUrl: `${config.publicUrl}/k/${s.token}`,
    shortUrl: `${config.publicUrl.replace(/^https?:\/\//, '')}/k/${k.code}`,
    createdAt: s.created_at,
    expiresAt: s.expires_at,
    documents: docs.map(serializeDocument),
    order: order ? serializeOrder(order) : null,
  };
}

/** Info kiosk + tarif untuk Layar Awal */
kioskRouter.get('/kiosks/:code', (req, res) => {
  const k = getKioskByCode(req.params.code);
  const t = getTariff(k.id);
  res.json({
    kiosk: serializeKiosk(k),
    tariff: { bw: t.bw, color: t.color, serviceFee: t.serviceFee, minTransaction: t.minTransaction, rounding: t.rounding },
    maxFileSizeMb: config.maxFileSize / 1024 / 1024,
  });
});

/** Hitung tagihan sementara (dipakai panel ringkasan di layar Pilih cetak) */
kioskRouter.post('/kiosks/:code/quote', (req, res) => {
  const k = getKioskByCode(req.params.code);
  const body = z.object({ bwPages: z.number().int().min(0), colorPages: z.number().int().min(0) }).parse(req.body);
  res.json(calculateQuote(body.bwPages, body.colorPages, { kioskId: k.id }));
});

/** Langkah "No HP": membuat sesi upload & QR */
kioskRouter.post('/kiosks/:code/sessions', (req, res) => {
  const k = getKioskByCode(req.params.code);
  if (!k.active) throw new HttpError(400, 'Kiosk sedang nonaktif');
  if (k.printer_status !== 'online') throw new HttpError(503, 'Printer sedang tidak tersedia. Silakan hubungi petugas.', 'PRINTER_UNAVAILABLE');
  const phone = normalizePhone(String(req.body?.phone ?? ''));
  if (!phone) throw new HttpError(400, 'Nomor HP tidak valid. Contoh: 0812 3456 4471');
  const c = one<CustomerRow>('SELECT * FROM customers WHERE phone = ?', phone);
  if (c?.blocked) throw new HttpError(403, 'Nomor ini diblokir. Silakan hubungi petugas.', 'BLOCKED');

  const id = uuid();
  const token = randomToken(12);
  const now = new Date();
  run(
    'INSERT INTO sessions(id, token, kiosk_id, phone, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id,
    token,
    k.id,
    phone,
    'waiting_upload',
    now.toISOString(),
    addSeconds(now, config.uploadSessionTtl).toISOString(),
  );
  res.status(201).json(serializeSession(one<SessionRow>('SELECT * FROM sessions WHERE id = ?', id)!));
});

function getSession(id: string) {
  const s = one<SessionRow>('SELECT * FROM sessions WHERE id = ?', id);
  if (!s) throw new HttpError(404, 'Sesi tidak ditemukan');
  return s;
}

kioskRouter.get('/sessions/:id', (req, res) => {
  res.json(serializeSession(getSession(req.params.id)));
});

/** Perpanjang QR upload (mis. pelanggan butuh waktu lebih) */
kioskRouter.post('/sessions/:id/extend', (req, res) => {
  const s = getSession(req.params.id);
  if (!['waiting_upload', 'uploaded', 'expired'].includes(s.status)) throw new HttpError(400, 'Sesi tidak aktif');
  // Sesi yang kedaluwarsa sudah dihapus file-nya oleh sweeper → mulai lagi dari menunggu upload
  const docsLeft = one<{ n: number }>('SELECT COUNT(*) n FROM documents WHERE session_id = ? AND deleted = 0', s.id)!.n;
  run(
    'UPDATE sessions SET expires_at = ?, status = ? WHERE id = ?',
    addSeconds(new Date(), config.uploadSessionTtl).toISOString(),
    docsLeft ? 'uploaded' : 'waiting_upload',
    s.id,
  );
  const dto = serializeSession(getSession(s.id));
  emitTo(rooms.session(s.id), 'session:updated', dto);
  res.json(dto);
});

kioskRouter.post('/sessions/:id/cancel', async (req, res) => {
  await cancelSession(getSession(req.params.id).id);
  res.json({ ok: true });
});

/** Kembali dari Pilih cetak ke QR untuk tambah dokumen */
kioskRouter.post('/sessions/:id/reopen', (req, res) => {
  const s = getSession(req.params.id);
  if (['completed', 'cancelled', 'expired'].includes(s.status)) throw new HttpError(400, 'Sesi sudah berakhir');
  run(
    "UPDATE sessions SET status = 'uploaded', expires_at = ? WHERE id = ?",
    addSeconds(new Date(), config.uploadSessionTtl).toISOString(),
    s.id,
  );
  run("UPDATE orders SET status = 'cancelled' WHERE session_id = ? AND status = 'pending_payment'", s.id);
  const dto = serializeSession(getSession(s.id));
  emitTo(rooms.session(s.id), 'session:updated', dto);
  res.json(dto);
});

/** Hapus satu dokumen dari sesi (di layar kiosk) */
kioskRouter.delete('/sessions/:id/documents/:docId', (req, res) => {
  const s = getSession(req.params.id);
  run('UPDATE documents SET deleted = 1 WHERE id = ? AND session_id = ?', req.params.docId, s.id);
  const dto = serializeSession(getSession(s.id));
  emitTo(rooms.session(s.id), 'session:updated', dto);
  res.json(dto);
});

/** "Lihat Tagihan": membuat order + QRIS */
kioskRouter.post('/sessions/:id/order', async (req, res) => {
  const s = getSession(req.params.id);
  if (!['uploaded', 'ordered'].includes(s.status)) throw new HttpError(400, 'Sesi tidak dalam tahap pemilihan cetak');
  const body = z
    .object({
      selection: z.array(z.object({ docId: z.string(), page: z.number().int().min(1), mode: z.enum(['bw', 'color', 'skip']) })),
    })
    .parse(req.body);
  const order = await createOrderFromSession(s, body.selection);
  res.status(201).json(serializeOrder(order));
});

kioskRouter.get('/orders/:id', (req, res) => {
  const o = getOrder(req.params.id);
  if (!o) throw new HttpError(404, 'Order tidak ditemukan');
  res.json(serializeOrder(o));
});

kioskRouter.post('/orders/:id/cancel', (req, res) => {
  const o = cancelOrder(req.params.id);
  if (o.session_id) run("UPDATE sessions SET status = 'uploaded' WHERE id = ?", o.session_id);
  res.json(serializeOrder(o));
});

kioskRouter.post('/orders/:id/regenerate', async (req, res) => {
  res.json(serializeOrder(await regenerateQris(req.params.id)));
});

/** Heartbeat dari kiosk / mini-PC */
kioskRouter.post('/kiosks/:code/heartbeat', (req, res) => {
  const k = getKioskByCode(req.params.code);
  run('UPDATE kiosks SET last_heartbeat = ? WHERE id = ?', nowIso(), k.id);
  res.json({ ok: true });
});
