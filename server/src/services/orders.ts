import { config } from '../config.js';
import { all, nowIso, one, run, tx } from '../db.js';
import { safeUnlink } from '../lib/files.js';
import { calculateQuote } from '../lib/pricing.js';
import { HttpError, maskPhone, newPrintJobId, nextOrderId } from '../lib/util.js';
import { emitTo, rooms } from '../realtime.js';
import type { DocumentRow, KioskRow, OrderRow, OrderStatus, PageSelection, SessionRow } from '../types.js';
import { createQrisCharge } from './payment.js';
import { checkReady, consumeSupplies, expandSelection, PrinterError, sendToPrinter } from './printer.js';
import { receiptMessage, sendWhatsApp } from './whatsapp.js';

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending_payment: 'Menunggu bayar',
  paid: 'Lunas · antre cetak',
  printing: 'Lunas · mencetak',
  printed: 'Lunas · tercetak',
  print_paused: 'Lunas · tertunda',
  print_failed: 'Lunas · gagal cetak',
  expired: 'Kedaluwarsa',
  cancelled: 'Dibatalkan',
};

export function printType(o: Pick<OrderRow, 'bw_pages' | 'color_pages'>): 'B/W' | 'Warna' | 'Campuran' {
  if (o.bw_pages && o.color_pages) return 'Campuran';
  return o.color_pages ? 'Warna' : 'B/W';
}

export function getKiosk(id: number) {
  return one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', id);
}

export function serializeKiosk(k: KioskRow) {
  return {
    id: k.id,
    code: k.code,
    letter: k.letter,
    name: k.name,
    location: k.location,
    theme: k.theme,
    printerStatus: k.printer_status,
    printerMessage: k.printer_message,
    paperSheets: k.paper_sheets,
    paperCapacity: k.paper_capacity,
    paperPct: Math.round((k.paper_sheets / Math.max(1, k.paper_capacity)) * 100),
    inkBlackPct: Math.round(k.ink_black_pct),
    inkColorPct: Math.round(k.ink_color_pct),
    active: !!k.active,
    lastHeartbeat: k.last_heartbeat,
  };
}

export function serializeOrder(o: OrderRow, opts: { maskPhone?: boolean } = {}) {
  const k = getKiosk(o.kiosk_id);
  return {
    id: o.id,
    printJobId: o.print_job_id,
    sessionId: o.session_id,
    kiosk: k ? { id: k.id, code: k.code, letter: k.letter, name: k.name } : null,
    phone: opts.maskPhone === false ? o.phone : maskPhone(o.phone),
    phoneMasked: maskPhone(o.phone),
    fileNames: o.file_names,
    bwPages: o.bw_pages,
    colorPages: o.color_pages,
    skippedPages: o.skipped_pages,
    totalPages: o.bw_pages + o.color_pages,
    printType: printType(o),
    priceBw: o.price_bw,
    priceColor: o.price_color,
    subtotal: o.subtotal,
    discount: o.discount,
    promoName: o.promo_name,
    serviceFee: o.service_fee,
    total: o.total,
    status: o.status,
    statusLabel: STATUS_LABEL[o.status],
    paymentMethod: o.payment_method,
    paymentChannel: o.payment_channel,
    paymentRef: o.payment_ref,
    qrString: o.status === 'pending_payment' ? o.qr_string : null,
    pagesPrinted: o.pages_printed,
    failureReason: o.failure_reason,
    receiptSent: !!o.receipt_sent,
    createdAt: o.created_at,
    expiresAt: o.expires_at,
    paidAt: o.paid_at,
    printedAt: o.printed_at,
  };
}
export type OrderDTO = ReturnType<typeof serializeOrder>;

export function getOrder(id: string) {
  return one<OrderRow>('SELECT * FROM orders WHERE id = ?', id);
}

function broadcastOrder(o: OrderRow) {
  const k = getKiosk(o.kiosk_id);
  const dto = serializeOrder(o);
  if (k) emitTo(rooms.kiosk(k.code), 'order:updated', dto);
  if (o.session_id) emitTo(rooms.session(o.session_id), 'order:updated', dto);
  emitTo(rooms.admin, 'order:updated', dto);
}

export function broadcastKiosk(kioskId: number) {
  const k = getKiosk(kioskId);
  if (!k) return;
  const dto = serializeKiosk(k);
  emitTo(rooms.admin, 'kiosk:updated', dto);
  emitTo(rooms.kiosk(k.code), 'kiosk:updated', dto);
}

export function notifyAdmin(type: 'printer' | 'order' | 'payment', title: string, body: string, orderId?: string, kioskId?: number) {
  const r = run(
    'INSERT INTO notifications(type, title, body, order_id, kiosk_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    type,
    title,
    body,
    orderId ?? null,
    kioskId ?? null,
    nowIso(),
  );
  emitTo(rooms.admin, 'notification', { id: Number(r.lastInsertRowid), type, title, body, orderId, createdAt: nowIso(), read: false });
}

function setStatus(id: string, status: OrderStatus, extra: Partial<OrderRow> = {}) {
  const fields = { status, ...extra } as Record<string, unknown>;
  const keys = Object.keys(fields);
  run(`UPDATE orders SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...(keys.map((k) => fields[k]) as never[]), id);
  const o = getOrder(id)!;
  broadcastOrder(o);
  return o;
}

export function touchCustomer(phone: string) {
  const now = nowIso();
  run(
    `INSERT INTO customers(phone, first_seen, last_seen) VALUES (?, ?, ?)
     ON CONFLICT(phone) DO UPDATE SET last_seen = excluded.last_seen`,
    phone,
    now,
    now,
  );
}

// ---------------------------------------------------------------- Pembuatan tagihan

export async function createOrderFromSession(session: SessionRow, selection: PageSelection[]): Promise<OrderRow> {
  const docs = all<DocumentRow>('SELECT * FROM documents WHERE session_id = ? AND submitted = 1 AND deleted = 0', session.id);
  if (!docs.length) throw new HttpError(400, 'Belum ada dokumen yang dikirim.');

  // Validasi pilihan halaman terhadap dokumen milik sesi
  const valid = new Map(docs.map((d) => [d.id, d.pages]));
  const clean: PageSelection[] = [];
  const seen = new Set<string>();
  for (const s of selection) {
    const max = valid.get(s.docId);
    if (!max || s.page < 1 || s.page > max || !['bw', 'color', 'skip'].includes(s.mode)) continue;
    const key = `${s.docId}:${s.page}`;
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(s);
  }
  // Halaman yang tidak disebut dianggap tidak dicetak
  const total = docs.reduce((a, d) => a + d.pages, 0);
  const bw = clean.filter((s) => s.mode === 'bw').length;
  const color = clean.filter((s) => s.mode === 'color').length;
  if (bw + color === 0) throw new HttpError(400, 'Pilih minimal satu halaman untuk dicetak.');

  const q = calculateQuote(bw, color, { kioskId: session.kiosk_id });
  const tariffBw = q.priceBw;

  // Batalkan tagihan lama yang belum dibayar dari sesi yang sama
  for (const old of all<OrderRow>("SELECT * FROM orders WHERE session_id = ? AND status = 'pending_payment'", session.id)) {
    setStatus(old.id, 'cancelled');
  }

  const id = nextOrderId();
  const charge = await createQrisCharge({ id, total: q.total, phone: session.phone });
  const now = nowIso();
  run(
    `INSERT INTO orders(id, print_job_id, session_id, kiosk_id, phone, file_names, selection, bw_pages, color_pages, skipped_pages,
       price_bw, price_color, subtotal, discount, promo_name, service_fee, total, status, payment_method, payment_ref, qr_string,
       created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_payment', 'QRIS', ?, ?, ?, ?)`,
    id,
    newPrintJobId(),
    session.id,
    session.kiosk_id,
    session.phone,
    docs.map((d) => d.original_name).join(', '),
    JSON.stringify(clean),
    bw,
    color,
    total - bw - color,
    tariffBw,
    q.priceColor,
    q.subtotal,
    q.discount,
    q.promoName,
    q.serviceFee,
    q.total,
    charge.reference,
    charge.qrString,
    now,
    charge.expiresAt.toISOString(),
  );
  run("UPDATE sessions SET status = 'ordered', expires_at = ? WHERE id = ?", charge.expiresAt.toISOString(), session.id);
  const order = getOrder(id)!;
  broadcastOrder(order);
  return order;
}

/** Tagihan kedaluwarsa → buat QRIS baru untuk order yang sama (flowchart: "Tagihan kedaluwarsa? Ya → Generate tagihan QRIS"). */
export async function regenerateQris(orderId: string) {
  const o = getOrder(orderId);
  if (!o) throw new HttpError(404, 'Order tidak ditemukan');
  if (!['pending_payment', 'expired'].includes(o.status)) throw new HttpError(400, 'Order tidak menunggu pembayaran');
  const charge = await createQrisCharge(o);
  if (o.session_id) run('UPDATE sessions SET expires_at = ? WHERE id = ?', charge.expiresAt.toISOString(), o.session_id);
  return setStatus(o.id, 'pending_payment', {
    payment_ref: charge.reference,
    qr_string: charge.qrString,
    expires_at: charge.expiresAt.toISOString(),
  });
}

export function cancelOrder(orderId: string) {
  const o = getOrder(orderId);
  if (!o) throw new HttpError(404, 'Order tidak ditemukan');
  if (o.status !== 'pending_payment') throw new HttpError(400, 'Order sudah dibayar dan tidak bisa dibatalkan');
  return setStatus(o.id, 'cancelled');
}

// ---------------------------------------------------------------- Pembayaran

export async function markPaid(reference: string, channel = 'QRIS') {
  const o = one<OrderRow>('SELECT * FROM orders WHERE payment_ref = ? OR id = ?', reference, reference);
  if (!o) throw new HttpError(404, 'Tagihan tidak ditemukan');
  if (o.status !== 'pending_payment') return o; // idempotent
  if (o.expires_at && new Date(o.expires_at) < new Date()) throw new HttpError(400, 'Tagihan sudah kedaluwarsa');

  const paid = setStatus(o.id, 'paid', { paid_at: nowIso(), payment_channel: channel });
  touchCustomer(o.phone);
  const k = getKiosk(o.kiosk_id)!;
  notifyAdmin('payment', `Pembayaran diterima #${o.id}`, `${maskPhone(o.phone)} · ${k.name}`, o.id, k.id);

  // Kirim kode transaksi & struk via WhatsApp
  sendWhatsApp(o.phone, receiptMessage(paid, k.name)).then((ok) => ok && run('UPDATE orders SET receipt_sent = 1 WHERE id = ?', o.id));

  enqueuePrint(o.id);
  return paid;
}

// ---------------------------------------------------------------- Pencetakan

const kioskQueues = new Map<number, Promise<void>>();

/** Antrean cetak per kiosk agar satu printer tidak menerima dua job bersamaan. */
export function enqueuePrint(orderId: string, opts: { fromStart?: boolean } = {}) {
  const o = getOrder(orderId);
  if (!o) return;
  const prev = kioskQueues.get(o.kiosk_id) ?? Promise.resolve();
  const next = prev.then(() => runPrint(orderId, opts)).catch((e) => console.error('[print]', e));
  kioskQueues.set(o.kiosk_id, next);
}

async function runPrint(orderId: string, opts: { fromStart?: boolean }) {
  const o = getOrder(orderId);
  if (!o || !['paid', 'print_paused', 'print_failed'].includes(o.status)) return;
  const kiosk = getKiosk(o.kiosk_id)!;
  const docs = all<DocumentRow>('SELECT * FROM documents WHERE session_id = ?', o.session_id ?? '');
  const selection = JSON.parse(o.selection) as PageSelection[];
  const allPages = expandSelection(selection, docs);

  if (docs.some((d) => d.deleted) || !allPages.length) {
    setStatus(o.id, 'print_failed', { failure_reason: 'File sudah dihapus sesuai kebijakan retensi' });
    return;
  }

  const startAt = opts.fromStart ? 0 : o.pages_printed;
  const pages = allPages.slice(startAt);

  const notReady = checkReady(kiosk, pages);
  if (notReady) {
    setStatus(o.id, 'print_paused', { failure_reason: notReady });
    notifyAdmin('printer', `Cetak tertunda #${o.id}`, `${kiosk.name}: ${notReady}. Lakukan recovery atau alihkan ke printer lain.`, o.id, kiosk.id);
    return;
  }

  let printed = startAt;
  setStatus(o.id, 'printing', { failure_reason: null, pages_printed: printed });
  try {
    await sendToPrinter({
      jobId: o.print_job_id,
      kiosk,
      pages,
      onPage: (p) => {
        printed++;
        consumeSupplies(kiosk.id, p.mode);
        run('UPDATE orders SET pages_printed = ? WHERE id = ?', printed, o.id);
        const progress = { orderId: o.id, printed, total: allPages.length };
        emitTo(rooms.kiosk(kiosk.code), 'print:progress', progress);
        if (o.session_id) emitTo(rooms.session(o.session_id), 'print:progress', progress);
        emitTo(rooms.admin, 'print:progress', progress);
      },
    });
    const done = setStatus(o.id, 'printed', { printed_at: nowIso(), pages_printed: allPages.length, failure_reason: null });
    if (o.session_id) run("UPDATE sessions SET status = 'completed' WHERE id = ?", o.session_id);
    sendWhatsApp(o.phone, `Cetak selesai ✅ Order #${o.id} (${done.bw_pages + done.color_pages} halaman). Silakan ambil di slot output ${kiosk.name}. Terima kasih telah menggunakan Cetakin!`);
    scheduleRetention(o.id);
  } catch (e) {
    const reason = e instanceof PrinterError ? e.message : `Kesalahan printer: ${(e as Error).message}`;
    setStatus(o.id, 'print_failed', { failure_reason: reason, pages_printed: printed });
    run("UPDATE kiosks SET printer_status = 'error', printer_message = ? WHERE id = ?", reason, kiosk.id);
    notifyAdmin('printer', `Gagal cetak #${o.id}`, `${kiosk.name}: ${reason}. Tercetak ${printed}/${allPages.length} halaman.`, o.id, kiosk.id);
  } finally {
    broadcastKiosk(kiosk.id);
  }
}

/** Recovery: cetak ulang (sisa halaman atau dari awal), opsional dialihkan ke kiosk lain. */
export function reprintOrder(orderId: string, opts: { kioskId?: number; fromStart?: boolean }) {
  const o = getOrder(orderId);
  if (!o) throw new HttpError(404, 'Order tidak ditemukan');
  if (!['print_failed', 'print_paused', 'printed', 'paid'].includes(o.status)) throw new HttpError(400, 'Order belum dibayar');
  const docs = all<DocumentRow>('SELECT * FROM documents WHERE session_id = ?', o.session_id ?? '');
  if (!docs.length || docs.some((d) => d.deleted)) throw new HttpError(400, 'File sudah dihapus sesuai kebijakan retensi, tidak bisa dicetak ulang');
  if (opts.kioskId && opts.kioskId !== o.kiosk_id) {
    const k = getKiosk(opts.kioskId);
    if (!k) throw new HttpError(404, 'Kiosk tujuan tidak ditemukan');
    run('UPDATE orders SET kiosk_id = ? WHERE id = ?', k.id, o.id);
  }
  const fromStart = opts.fromStart || o.status === 'printed';
  setStatus(o.id, 'print_paused', { failure_reason: 'Menunggu cetak ulang', pages_printed: fromStart ? 0 : o.pages_printed });
  enqueuePrint(o.id, { fromStart });
  return getOrder(o.id)!;
}

/** Saat printer kembali siap, lanjutkan order yang tertunda di kiosk tersebut. */
export function resumePausedOrders(kioskId: number) {
  for (const o of all<OrderRow>("SELECT * FROM orders WHERE kiosk_id = ? AND status = 'print_paused' ORDER BY paid_at", kioskId)) {
    enqueuePrint(o.id);
  }
}

// ---------------------------------------------------------------- Retensi file

async function deleteSessionFiles(sessionId: string) {
  const docs = all<DocumentRow>('SELECT * FROM documents WHERE session_id = ? AND deleted = 0', sessionId);
  for (const d of docs) {
    await safeUnlink(d.stored_path);
    if (d.preview_path !== d.stored_path) await safeUnlink(d.preview_path);
  }
  run('UPDATE documents SET deleted = 1, stored_path = NULL, preview_path = NULL WHERE session_id = ?', sessionId);
}

function scheduleRetention(orderId: string) {
  const o = getOrder(orderId);
  if (!o?.session_id) return;
  const sid = o.session_id;
  setTimeout(() => void deleteSessionFiles(sid), config.retentionMinutes * 60_000);
}

export async function cancelSession(sessionId: string) {
  const s = one<SessionRow>('SELECT * FROM sessions WHERE id = ?', sessionId);
  if (!s) return;
  const paid = one<OrderRow>(
    "SELECT * FROM orders WHERE session_id = ? AND status NOT IN ('pending_payment','cancelled','expired')",
    sessionId,
  );
  if (paid) return; // sesi sudah dibayar: file dipertahankan sampai tercetak
  tx(() => {
    run("UPDATE orders SET status = 'cancelled' WHERE session_id = ? AND status = 'pending_payment'", sessionId);
    run("UPDATE sessions SET status = 'cancelled' WHERE id = ?", sessionId);
  });
  emitTo(rooms.session(sessionId), 'session:cancelled', {});
  await deleteSessionFiles(sessionId);
}

/** Dijalankan tiap 30 detik: kedaluwarsakan sesi & tagihan, hapus file sesuai kebijakan retensi. */
export async function sweep() {
  const now = nowIso();
  for (const o of all<OrderRow>("SELECT * FROM orders WHERE status = 'pending_payment' AND expires_at < ?", now)) {
    setStatus(o.id, 'expired');
  }
  for (const s of all<SessionRow>("SELECT * FROM sessions WHERE status IN ('waiting_upload','uploaded') AND expires_at < ?", now)) {
    run("UPDATE sessions SET status = 'expired' WHERE id = ?", s.id);
    emitTo(rooms.session(s.id), 'session:expired', {});
    await deleteSessionFiles(s.id);
  }
  // Sesi berorder yang tagihannya kedaluwarsa > 1 jam tanpa dibayar
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  for (const s of all<SessionRow>(
    `SELECT s.* FROM sessions s WHERE s.status IN ('ordered','cancelled','expired') AND s.expires_at < ?
       AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.session_id = s.id AND o.status NOT IN ('pending_payment','cancelled','expired'))
       AND EXISTS (SELECT 1 FROM documents d WHERE d.session_id = s.id AND d.deleted = 0)`,
    hourAgo,
  )) {
    await deleteSessionFiles(s.id);
  }
  // Tercetak: hapus setelah masa retensi
  const retentionCut = new Date(Date.now() - config.retentionMinutes * 60_000).toISOString();
  for (const o of all<OrderRow>(
    `SELECT o.* FROM orders o WHERE o.status = 'printed' AND o.printed_at < ?
       AND EXISTS (SELECT 1 FROM documents d WHERE d.session_id = o.session_id AND d.deleted = 0)`,
    retentionCut,
  )) {
    if (o.session_id) await deleteSessionFiles(o.session_id);
  }
  // Gagal/tertunda lebih dari 24 jam: hapus file (kompensasi ditangani admin)
  const dayAgo = new Date(Date.now() - 86400_000).toISOString();
  for (const o of all<OrderRow>(
    `SELECT o.* FROM orders o WHERE o.status IN ('print_failed','print_paused') AND o.paid_at < ?
       AND EXISTS (SELECT 1 FROM documents d WHERE d.session_id = o.session_id AND d.deleted = 0)`,
    dayAgo,
  )) {
    if (o.session_id) await deleteSessionFiles(o.session_id);
  }
}
