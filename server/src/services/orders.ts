import { config } from '../config.js';
import { all, nowIso, one, run, tx } from '../db.js';
import { safeUnlink } from '../lib/files.js';
import { calculateQuote } from '../lib/pricing.js';
import { HttpError, maskPhone, newPrintJobId, nextOrderId } from '../lib/util.js';
import { emitTo, rooms } from '../realtime.js';
import type { DocumentRow, KioskRow, OrderRow, OrderStatus, PageSelection, SessionRow } from '../types.js';
import { createQrisCharge, getMidtransStatus } from './payment.js';
import { checkReady, consumeSupplies, DocumentError, expandSelection, PrinterError, sendToPrinter } from './printer.js';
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

export const getKiosk = (id: number) => one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', id);

export async function kioskMap() {
  return new Map((await all<KioskRow>('SELECT * FROM kiosks')).map((k) => [k.id, k]));
}

/** Data kiosk untuk klien — tanpa device_key_hash. */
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
    paired: !!k.device_key_hash,
    lastHeartbeat: k.last_heartbeat,
  };
}

/** Nomor HP selalu disamarkan ke klien publik; versi lengkap hanya untuk admin (opts.fullPhone). */
export function serializeOrder(o: OrderRow, kiosks: Map<number, KioskRow>, opts: { fullPhone?: boolean } = {}) {
  const k = kiosks.get(o.kiosk_id);
  return {
    id: o.id,
    printJobId: o.print_job_id,
    sessionId: o.session_id,
    kiosk: k ? { id: k.id, code: k.code, letter: k.letter, name: k.name } : null,
    phone: opts.fullPhone ? o.phone : maskPhone(o.phone),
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
    paymentRef: opts.fullPhone ? o.payment_ref : null,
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

export async function orderDTO(o: OrderRow, opts: { fullPhone?: boolean } = {}) {
  return serializeOrder(o, await kioskMap(), opts);
}
export async function orderDTOs(rows: OrderRow[], opts: { fullPhone?: boolean } = {}) {
  const m = await kioskMap();
  return rows.map((o) => serializeOrder(o, m, opts));
}

export const getOrder = (id: string) => one<OrderRow>('SELECT * FROM orders WHERE id = ?', id);

async function broadcastOrder(o: OrderRow) {
  const m = await kioskMap();
  const pub = serializeOrder(o, m);
  const k = m.get(o.kiosk_id);
  if (k) emitTo(rooms.kiosk(k.code), 'order:updated', pub);
  if (o.session_id) emitTo(rooms.session(o.session_id), 'order:updated', pub);
  emitTo(rooms.admin, 'order:updated', pub);
}

export async function broadcastKiosk(kioskId: number) {
  const k = await getKiosk(kioskId);
  if (!k) return;
  const dto = serializeKiosk(k);
  emitTo(rooms.admin, 'kiosk:updated', dto);
  emitTo(rooms.kiosk(k.code), 'kiosk:updated', dto);
}

export async function notifyAdmin(type: 'printer' | 'order' | 'payment', title: string, body: string, orderId?: string, kioskId?: number) {
  const createdAt = nowIso();
  const r = await run(
    'INSERT INTO notifications(type, title, body, order_id, kiosk_id, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
    type,
    title,
    body,
    orderId ?? null,
    kioskId ?? null,
    createdAt,
  );
  emitTo(rooms.admin, 'notification', { id: r.rows[0]?.id, type, title, body, orderId, createdAt, read: false });
}

const ORDER_COLUMNS = new Set([
  'status', 'paid_at', 'printed_at', 'payment_channel', 'payment_ref', 'qr_string', 'expires_at', 'failure_reason', 'pages_printed', 'kiosk_id',
]);

async function setStatus(id: string, status: OrderStatus, extra: Partial<Record<string, unknown>> = {}) {
  const fields = { status, ...extra };
  const keys = Object.keys(fields).filter((k) => ORDER_COLUMNS.has(k)); // whitelist kolom: tidak ada nama kolom dari input
  await run(`UPDATE orders SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...(keys.map((k) => fields[k as keyof typeof fields]) as never[]), id);
  const o = (await getOrder(id))!;
  await broadcastOrder(o);
  return o;
}

export async function touchCustomer(phone: string) {
  const now = nowIso();
  await run(
    `INSERT INTO customers(phone, first_seen, last_seen) VALUES (?, ?, ?)
     ON CONFLICT(phone) DO UPDATE SET last_seen = excluded.last_seen`,
    phone,
    now,
    now,
  );
}

// ---------------------------------------------------------------- Pembuatan tagihan

export async function createOrderFromSession(session: SessionRow, selection: PageSelection[]): Promise<OrderRow> {
  const docs = await all<DocumentRow>('SELECT * FROM documents WHERE session_id = ? AND submitted = 1 AND deleted = 0', session.id);
  if (!docs.length) throw new HttpError(400, 'Belum ada dokumen yang dikirim.');

  // Validasi pilihan halaman terhadap dokumen milik sesi (input klien tidak dipercaya)
  const valid = new Map(docs.map((d) => [d.id, d.pages]));
  const clean: PageSelection[] = [];
  const seen = new Set<string>();
  for (const s of selection) {
    const max = valid.get(s.docId);
    if (!max || s.page < 1 || s.page > max || !['bw', 'color', 'skip'].includes(s.mode)) continue;
    const key = `${s.docId}:${s.page}`;
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push({ docId: s.docId, page: s.page, mode: s.mode });
  }
  const total = docs.reduce((a, d) => a + d.pages, 0);
  const bw = clean.filter((s) => s.mode === 'bw').length;
  const color = clean.filter((s) => s.mode === 'color').length;
  if (bw + color === 0) throw new HttpError(400, 'Pilih minimal satu halaman untuk dicetak.');
  // Jangan tagih dokumen yang tidak bisa dicetak printer sungguhan (DOCX tanpa LibreOffice)
  const unprintable = config.printerMode === 'mock' ? undefined : docs.find((d) => !d.preview_path && clean.some((s) => s.docId === d.id && s.mode !== 'skip'));
  if (unprintable) throw new HttpError(400, `Dokumen ${unprintable.original_name} belum bisa dicetak. Kirim ulang dalam format PDF.`);

  const q = await calculateQuote(bw, color, { kioskId: session.kiosk_id });
  const id = await nextOrderId();
  const charge = await createQrisCharge({ id, total: q.total, phone: session.phone });

  await tx(async () => {
    // Batalkan tagihan lama yang belum dibayar dari sesi yang sama
    await run("UPDATE orders SET status = 'cancelled' WHERE session_id = ? AND status = 'pending_payment'", session.id);
    await run(
      `INSERT INTO orders(id, print_job_id, session_id, kiosk_id, phone, file_names, selection, bw_pages, color_pages, skipped_pages,
         price_bw, price_color, subtotal, discount, promo_name, service_fee, total, status, payment_method, payment_ref, qr_string,
         created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_payment', 'QRIS', ?, ?, ?, ?)`,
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
      q.priceBw,
      q.priceColor,
      q.subtotal,
      q.discount,
      q.promoName,
      q.serviceFee,
      q.total,
      charge.reference,
      charge.qrString,
      nowIso(),
      charge.expiresAt.toISOString(),
    );
    await run("UPDATE sessions SET status = 'ordered', expires_at = ? WHERE id = ?", charge.expiresAt.toISOString(), session.id);
  });
  const order = (await getOrder(id))!;
  await broadcastOrder(order);
  return order;
}

/** Tagihan kedaluwarsa → buat QRIS baru untuk order yang sama (flowchart: "Tagihan kedaluwarsa? Ya → Generate tagihan QRIS"). */
export async function regenerateQris(o: OrderRow) {
  if (!['pending_payment', 'expired'].includes(o.status)) throw new HttpError(400, 'Order tidak menunggu pembayaran');
  const charge = await createQrisCharge(o);
  if (o.session_id) await run('UPDATE sessions SET expires_at = ? WHERE id = ?', charge.expiresAt.toISOString(), o.session_id);
  return setStatus(o.id, 'pending_payment', { payment_ref: charge.reference, qr_string: charge.qrString, expires_at: charge.expiresAt.toISOString() });
}

export async function cancelOrder(o: OrderRow) {
  if (o.status !== 'pending_payment') throw new HttpError(400, 'Order sudah dibayar dan tidak bisa dibatalkan');
  return setStatus(o.id, 'cancelled');
}

// ---------------------------------------------------------------- Pembayaran

/**
 * Tandai lunas secara atomik (UPDATE ... WHERE status = 'pending_payment'), sehingga notifikasi ganda
 * dari payment gateway tidak memicu cetak dua kali. Nominal wajib sama dengan tagihan.
 */
export async function markPaid(reference: string, channel = 'QRIS', amount?: number, opts: { confirmed?: boolean } = {}) {
  // confirmed = uang sudah diterima payment gateway. Referensi Midtrans "<orderId>-<timestamp>": QR lama dari order
  // yang sama (sebelum "Buat QRIS baru") tetap dihitung untuk order itu.
  const o =
    (await one<OrderRow>('SELECT * FROM orders WHERE payment_ref = ?', reference)) ?? (opts.confirmed ? await getOrder(reference.replace(/-\d+$/, '')) : undefined);
  if (!o) throw new HttpError(404, 'Tagihan tidak ditemukan');
  if (amount !== undefined && amount !== o.total) throw new HttpError(400, 'Nominal pembayaran tidak sesuai tagihan');
  // Uang sudah masuk: terima juga tagihan yang baru saja kedaluwarsa selama pelanggan masih di sesi yang sama
  const payable = opts.confirmed
    ? "(status = 'pending_payment' OR (status = 'expired' AND EXISTS (SELECT 1 FROM sessions s WHERE s.id = orders.session_id AND s.status = 'ordered')))"
    : "status = 'pending_payment' AND expires_at > now()";
  const updated = await one<OrderRow>(
    `UPDATE orders SET status = 'paid', paid_at = ?, payment_channel = ? WHERE id = ? AND ${payable} RETURNING *`,
    nowIso(),
    channel.slice(0, 40),
    o.id,
  );
  if (!updated) {
    if (['paid', 'printing', 'printed', 'print_paused', 'print_failed'].includes(o.status)) return o; // sudah diproses sebelumnya (idempotent)
    if (opts.confirmed) {
      // Pelanggan membayar order yang sudah batal / sesinya berakhir: jangan cetak, tapi jangan sampai uangnya tidak tercatat
      await notifyAdmin('payment', `Refund diperlukan #${o.id}`, `${maskPhone(o.phone)} membayar Rp${amount ?? o.total} via ${channel}, tetapi order sudah ${STATUS_LABEL[o.status].toLowerCase()}. Kembalikan dana secara manual.`, o.id, o.kiosk_id);
      return o;
    }
    throw new HttpError(400, 'Tagihan sudah kedaluwarsa');
  }
  await broadcastOrder(updated);
  await touchCustomer(o.phone);
  const k = (await getKiosk(o.kiosk_id))!;
  await notifyAdmin('payment', `Pembayaran diterima #${o.id}`, `${maskPhone(o.phone)} · ${k.name}`, o.id, k.id);

  void sendWhatsApp(o.phone, receiptMessage(updated, k.name))
    .then(async (ok) => {
      if (ok) await run('UPDATE orders SET receipt_sent = 1 WHERE id = ?', o.id);
    })
    .catch(() => {});
  enqueuePrint(o.id);
  return updated;
}

/**
 * Cadangan webhook: tanya status ke Midtrans untuk tagihan yang masih menunggu (dan yang baru kedaluwarsa).
 * Wajib untuk server lokal (http://192.168…) yang tidak bisa dijangkau webhook Midtrans.
 */
export async function pollPendingPayments() {
  if (config.paymentProvider !== 'midtrans') return;
  const cutoff = new Date(Date.now() - 2 * 60_000).toISOString();
  for (const o of await all<OrderRow>("SELECT * FROM orders WHERE status IN ('pending_payment','expired') AND payment_ref IS NOT NULL AND expires_at > ?", cutoff)) {
    const s = await getMidtransStatus(o.payment_ref!).catch(() => null);
    if (s?.paid) await markPaid(s.reference, s.channel, s.amount, { confirmed: true }).catch((e) => console.error('[midtrans]', o.id, (e as Error).message));
  }
}

// ---------------------------------------------------------------- Pencetakan

/** Dokumen yang benar-benar dipakai order (dokumen yang dihapus pelanggan sebelum kirim tidak ikut). */
export async function orderDocuments(o: OrderRow): Promise<DocumentRow[]> {
  const ids = [...new Set(o.selection.map((s) => s.docId))];
  if (!o.session_id || !ids.length) return [];
  const docs = await all<DocumentRow>('SELECT * FROM documents WHERE session_id = ? AND submitted = 1', o.session_id);
  return docs.filter((d) => ids.includes(d.id));
}

const kioskQueues = new Map<number, Promise<void>>();

/** Antrean cetak per kiosk agar satu printer tidak menerima dua job bersamaan. */
export function enqueuePrint(orderId: string, opts: { fromStart?: boolean } = {}) {
  void (async () => {
    const o = await getOrder(orderId);
    if (!o) return;
    const prev = kioskQueues.get(o.kiosk_id) ?? Promise.resolve();
    const next = prev.then(() => runPrint(orderId, opts)).catch((e) => console.error('[print]', e));
    kioskQueues.set(o.kiosk_id, next);
  })();
}

async function runPrint(orderId: string, opts: { fromStart?: boolean }) {
  const o = await getOrder(orderId);
  if (!o || !['paid', 'print_paused', 'print_failed'].includes(o.status)) return;
  const kiosk = (await getKiosk(o.kiosk_id))!;
  const docs = await orderDocuments(o);
  const allPages = expandSelection(o.selection, docs);

  if (docs.some((d) => d.deleted) || !allPages.length) {
    await setStatus(o.id, 'print_failed', { failure_reason: 'File sudah dihapus sesuai kebijakan retensi' });
    return;
  }

  const startAt = opts.fromStart ? 0 : o.pages_printed;
  const pages = allPages.slice(startAt);

  const notReady = checkReady(kiosk, pages);
  if (notReady) {
    await setStatus(o.id, 'print_paused', { failure_reason: notReady });
    await notifyAdmin('printer', `Cetak tertunda #${o.id}`, `${kiosk.name}: ${notReady}. Lakukan recovery atau alihkan ke printer lain.`, o.id, kiosk.id);
    return;
  }

  let printed = startAt;
  await setStatus(o.id, 'printing', { failure_reason: null, pages_printed: printed });
  try {
    await sendToPrinter({
      jobId: o.print_job_id,
      kiosk,
      pages,
      onPage: async (p) => {
        printed++;
        await consumeSupplies(kiosk.id, p.mode);
        await run('UPDATE orders SET pages_printed = ? WHERE id = ?', printed, o.id);
        const progress = { orderId: o.id, printed, total: allPages.length };
        emitTo(rooms.kiosk(kiosk.code), 'print:progress', progress);
        if (o.session_id) emitTo(rooms.session(o.session_id), 'print:progress', progress);
        emitTo(rooms.admin, 'print:progress', progress);
      },
    });
    const done = await setStatus(o.id, 'printed', { printed_at: nowIso(), pages_printed: allPages.length, failure_reason: null });
    if (o.session_id) await run("UPDATE sessions SET status = 'completed' WHERE id = ?", o.session_id);
    void sendWhatsApp(
      o.phone,
      `Cetak selesai ✅ Order #${o.id} (${done.bw_pages + done.color_pages} halaman). Silakan ambil di slot output ${kiosk.name}. Terima kasih telah menggunakan Cetakin!`,
    );
    scheduleRetention(o);
  } catch (e) {
    const reason = e instanceof PrinterError ? e.message : 'Kesalahan printer';
    if (!(e instanceof PrinterError)) console.error('[print]', e);
    await setStatus(o.id, 'print_failed', { failure_reason: reason, pages_printed: printed });
    if (!(e instanceof DocumentError)) await run("UPDATE kiosks SET printer_status = 'error', printer_message = ? WHERE id = ?", reason, kiosk.id);
    await notifyAdmin('printer', `Gagal cetak #${o.id}`, `${kiosk.name}: ${reason}. Tercetak ${printed}/${allPages.length} halaman.`, o.id, kiosk.id);
  } finally {
    await broadcastKiosk(kiosk.id);
  }
}

/** Recovery: cetak ulang (sisa halaman atau dari awal), opsional dialihkan ke kiosk lain. */
export async function reprintOrder(o: OrderRow, opts: { kioskId?: number; fromStart?: boolean }) {
  if (!['print_failed', 'print_paused', 'printed', 'paid'].includes(o.status)) throw new HttpError(400, 'Order belum dibayar');
  const docs = await orderDocuments(o);
  if (!docs.length || docs.some((d) => d.deleted)) throw new HttpError(400, 'File sudah dihapus sesuai kebijakan retensi, tidak bisa dicetak ulang');
  let kioskId = o.kiosk_id;
  if (opts.kioskId && opts.kioskId !== o.kiosk_id) {
    const k = await getKiosk(opts.kioskId);
    if (!k) throw new HttpError(404, 'Kiosk tujuan tidak ditemukan');
    kioskId = k.id;
  }
  const fromStart = opts.fromStart || o.status === 'printed';
  await setStatus(o.id, 'print_paused', { failure_reason: 'Menunggu cetak ulang', pages_printed: fromStart ? 0 : o.pages_printed, kiosk_id: kioskId });
  enqueuePrint(o.id, { fromStart });
  return (await getOrder(o.id))!;
}

/** Saat printer kembali siap, lanjutkan order yang tertunda di kiosk tersebut. */
export async function resumePausedOrders(kioskId: number) {
  for (const o of await all<OrderRow>("SELECT * FROM orders WHERE kiosk_id = ? AND status = 'print_paused' ORDER BY paid_at", kioskId)) {
    enqueuePrint(o.id);
  }
}

// ---------------------------------------------------------------- Retensi file

export async function deleteSessionFiles(sessionId: string) {
  const docs = await all<DocumentRow>('SELECT * FROM documents WHERE session_id = ? AND deleted = 0', sessionId);
  for (const d of docs) {
    await safeUnlink(d.stored_path);
    if (d.preview_path !== d.stored_path) await safeUnlink(d.preview_path);
  }
  await run('UPDATE documents SET deleted = 1, stored_path = NULL, preview_path = NULL WHERE session_id = ?', sessionId);
}

function scheduleRetention(o: OrderRow) {
  if (!o.session_id) return;
  const sid = o.session_id;
  setTimeout(() => void deleteSessionFiles(sid).catch(() => {}), config.retentionMinutes * 60_000);
}

export async function cancelSession(sessionId: string) {
  const paid = await one<OrderRow>(
    "SELECT * FROM orders WHERE session_id = ? AND status NOT IN ('pending_payment','cancelled','expired')",
    sessionId,
  );
  if (paid) return; // sesi sudah dibayar: file dipertahankan sampai tercetak
  await tx(async () => {
    await run("UPDATE orders SET status = 'cancelled' WHERE session_id = ? AND status = 'pending_payment'", sessionId);
    await run("UPDATE sessions SET status = 'cancelled' WHERE id = ?", sessionId);
  });
  emitTo(rooms.session(sessionId), 'session:cancelled', {});
  await deleteSessionFiles(sessionId);
}

/** Dijalankan tiap 30 detik: kedaluwarsakan sesi & tagihan, hapus file sesuai kebijakan retensi. */
export async function sweep() {
  const now = nowIso();
  for (const o of await all<OrderRow>("SELECT * FROM orders WHERE status = 'pending_payment' AND expires_at < ?", now)) {
    await setStatus(o.id, 'expired');
  }
  for (const s of await all<SessionRow>("SELECT * FROM sessions WHERE status IN ('waiting_upload','uploaded') AND expires_at < ?", now)) {
    await run("UPDATE sessions SET status = 'expired' WHERE id = ?", s.id);
    emitTo(rooms.session(s.id), 'session:expired', {});
    await deleteSessionFiles(s.id);
  }
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  for (const s of await all<SessionRow>(
    `SELECT s.* FROM sessions s WHERE s.status IN ('ordered','cancelled','expired') AND s.expires_at < ?
       AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.session_id = s.id AND o.status NOT IN ('pending_payment','cancelled','expired'))
       AND EXISTS (SELECT 1 FROM documents d WHERE d.session_id = s.id AND d.deleted = 0)`,
    hourAgo,
  )) {
    await deleteSessionFiles(s.id);
  }
  const retentionCut = new Date(Date.now() - config.retentionMinutes * 60_000).toISOString();
  for (const o of await all<OrderRow>(
    `SELECT o.* FROM orders o WHERE o.status = 'printed' AND o.printed_at < ?
       AND EXISTS (SELECT 1 FROM documents d WHERE d.session_id = o.session_id AND d.deleted = 0)`,
    retentionCut,
  )) {
    if (o.session_id) await deleteSessionFiles(o.session_id);
  }
  const dayAgo = new Date(Date.now() - 86400_000).toISOString();
  for (const o of await all<OrderRow>(
    `SELECT o.* FROM orders o WHERE o.status IN ('print_failed','print_paused') AND o.paid_at < ?
       AND EXISTS (SELECT 1 FROM documents d WHERE d.session_id = o.session_id AND d.deleted = 0)`,
    dayAgo,
  )) {
    if (o.session_id) await deleteSessionFiles(o.session_id);
  }
}
