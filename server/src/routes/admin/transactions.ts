import type { Request } from 'express';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { config } from '../../config.js';
import { all, one, run } from '../../db.js';
import { createRouter } from '../../lib/router.js';
import { audit } from '../../lib/security.js';
import { HttpError, rupiah } from '../../lib/util.js';
import { scopedKioskId } from '../../middleware/auth.js';
import { getKiosk, getOrder, kioskMap, orderDocuments, orderDTO, orderDTOs, reprintOrder, serializeOrder } from '../../services/orders.js';
import { receiptMessage, sendWhatsApp } from '../../services/whatsapp.js';
import type { OrderRow } from '../../types.js';
import { buildTxFilter, isPaidStatus, PAID_IN } from './common.js';

export const transactionsRouter = createRouter();

const SORTS: Record<string, string> = {
  newest: 'o.created_at DESC',
  oldest: 'o.created_at ASC',
  total_desc: 'o.total DESC',
  pages_desc: '(o.bw_pages + o.color_pages) DESC',
};

/** Order yang boleh diakses admin ini (operator dengan scope kiosk tidak bisa membuka kiosk lain) */
async function scopedOrder(req: Request, id: string) {
  const o = await getOrder(String(id).slice(0, 20));
  const scope = scopedKioskId(req);
  if (!o || (scope !== null && o.kiosk_id !== scope)) throw new HttpError(404, 'Order tidak ditemukan');
  return o;
}

/** Cegah formula injection saat dibuka di Excel (=, +, -, @ di awal sel) */
const cell = (v: unknown) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

transactionsRouter.get('/', async (req, res) => {
  const page = Math.max(1, Math.min(100000, Number(req.query.page) || 1));
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 10));
  const f = buildTxFilter(req);
  const sort = SORTS[String(req.query.sort)] ?? SORTS.newest;

  const total = (await one<{ n: number }>(`SELECT COUNT(*) n FROM orders o ${f.where}`, ...f.params))!.n;
  const rows = await all<OrderRow>(`SELECT o.* FROM orders o ${f.where} ORDER BY ${sort} LIMIT ? OFFSET ?`, ...f.params, pageSize, (page - 1) * pageSize);

  const fs = buildTxFilter(req, { ignoreStatus: true });
  const st = (await one<{ total: number; paid: number | null; pending: number | null; failed: number | null; amount: number | null }>(
    `SELECT COUNT(*) total,
       SUM(CASE WHEN o.status IN ${PAID_IN} THEN 1 ELSE 0 END) paid,
       SUM(CASE WHEN o.status = 'pending_payment' THEN 1 ELSE 0 END) pending,
       SUM(CASE WHEN o.status IN ('print_failed','print_paused') THEN 1 ELSE 0 END) failed,
       SUM(CASE WHEN o.status IN ${PAID_IN} THEN o.total ELSE 0 END) amount
     FROM orders o ${fs.where}`,
    ...fs.params,
  ))!;
  const methods = (await all<{ m: string }>('SELECT DISTINCT payment_channel m FROM orders WHERE payment_channel IS NOT NULL ORDER BY m')).map((r) => r.m);

  res.json({
    items: await orderDTOs(rows, { fullPhone: true }),
    page,
    pageSize,
    total,
    stats: { total: st.total, paid: st.paid ?? 0, pending: st.pending ?? 0, failed: st.failed ?? 0, amount: st.amount ?? 0 },
    methods,
  });
});

transactionsRouter.get('/export.xlsx', async (req, res) => {
  const f = buildTxFilter(req);
  const rows = await all<OrderRow>(`SELECT o.* FROM orders o ${f.where} ORDER BY o.created_at DESC LIMIT 50000`, ...f.params);
  await audit(req, 'export_transactions_xlsx', undefined, { rows: rows.length });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Transaksi');
  ws.columns = [
    { header: 'Order', key: 'id', width: 12 },
    { header: 'Print Job', key: 'job', width: 14 },
    { header: 'Waktu', key: 'time', width: 20 },
    { header: 'No HP', key: 'phone', width: 16 },
    { header: 'Kiosk', key: 'kiosk', width: 8 },
    { header: 'File', key: 'files', width: 36 },
    { header: 'Hal B/W', key: 'bw', width: 9 },
    { header: 'Hal Warna', key: 'color', width: 10 },
    { header: 'Jenis', key: 'type', width: 10 },
    { header: 'Diskon', key: 'discount', width: 10 },
    { header: 'Biaya layanan', key: 'fee', width: 13 },
    { header: 'Total', key: 'total', width: 12 },
    { header: 'Metode', key: 'method', width: 14 },
    { header: 'Status', key: 'status', width: 20 },
  ];
  const m = await kioskMap();
  for (const o of rows) {
    const d = serializeOrder(o, m, { fullPhone: true });
    ws.addRow({
      id: d.id,
      job: d.printJobId,
      time: new Date(d.createdAt).toLocaleString('id-ID', { timeZone: config.timezone }),
      phone: d.phone,
      kiosk: d.kiosk?.letter,
      files: cell(d.fileNames),
      bw: d.bwPages,
      color: d.colorPages,
      type: d.printType,
      discount: d.discount,
      fee: d.serviceFee,
      total: d.total,
      method: [d.paymentMethod, d.paymentChannel].filter(Boolean).join(' · '),
      status: d.statusLabel,
    });
  }
  ws.getRow(1).font = { bold: true };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="cetakin-transaksi.xlsx"');
  await wb.xlsx.write(res);
  res.end();
});

transactionsRouter.get('/export.pdf', async (req, res) => {
  const f = buildTxFilter(req);
  const rows = await all<OrderRow>(`SELECT o.* FROM orders o ${f.where} ORDER BY o.created_at DESC LIMIT 2000`, ...f.params);
  await audit(req, 'export_transactions_pdf', undefined, { rows: rows.length });
  const m = await kioskMap();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="cetakin-transaksi.pdf"');
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32 });
  doc.pipe(res);
  doc.fontSize(16).text('Laporan Transaksi Cetakin');
  doc.fontSize(9).fillColor('#555').text(`Dicetak ${new Date().toLocaleString('id-ID', { timeZone: config.timezone })} · ${rows.length} transaksi`);
  doc.moveDown();
  const cols = [
    ['Order', 60],
    ['Waktu', 95],
    ['No HP', 85],
    ['Kiosk', 35],
    ['File', 190],
    ['Hal', 35],
    ['Jenis', 55],
    ['Total', 70],
    ['Metode', 70],
    ['Status', 90],
  ] as const;
  const drawRow = (vals: string[], bold = false) => {
    const y = doc.y;
    let x = 32;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).fillColor('#111');
    vals.forEach((v, i) => {
      doc.text(v, x, y, { width: cols[i][1] - 4, height: 12, ellipsis: true, lineBreak: false });
      x += cols[i][1];
    });
    doc.y = y + 16;
    if (doc.y > doc.page.height - 40) doc.addPage();
  };
  drawRow(cols.map((c) => c[0]), true);
  let sum = 0;
  for (const o of rows) {
    const d = serializeOrder(o, m, { fullPhone: true });
    if (isPaidStatus(o.status)) sum += o.total;
    drawRow([
      d.id,
      new Date(d.createdAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short', timeZone: config.timezone }),
      d.phone,
      d.kiosk?.letter ?? '-',
      d.fileNames,
      String(d.totalPages),
      d.printType,
      rupiah(d.total),
      d.paymentChannel ?? d.paymentMethod ?? '-',
      d.statusLabel,
    ]);
  }
  doc.moveDown().font('Helvetica-Bold').fontSize(10).text(`Total nominal lunas: ${rupiah(sum)}`, 32);
  doc.end();
});

transactionsRouter.get('/:id', async (req, res) => {
  const o = await scopedOrder(req, req.params.id);
  const docs = await orderDocuments(o);
  const k = await getKiosk(o.kiosk_id);
  res.json({
    ...(await orderDTO(o, { fullPhone: true })),
    paymentRef: o.payment_ref,
    kioskName: k?.name,
    documents: docs.map((d) => ({ id: d.id, name: d.original_name, pages: d.pages, kind: d.kind, deleted: !!d.deleted })),
    filesAvailable: docs.length > 0 && docs.every((d) => !d.deleted),
  });
});

/** Recovery / cetak ulang, opsional dialihkan ke kiosk lain */
transactionsRouter.post('/:id/reprint', async (req, res) => {
  const body = z.object({ kioskId: z.number().int().optional(), fromStart: z.boolean().optional() }).parse(req.body ?? {});
  const o = await scopedOrder(req, req.params.id);
  const scope = scopedKioskId(req);
  if (scope !== null && body.kioskId && body.kioskId !== scope) throw new HttpError(403, 'Anda hanya dapat mengelola kiosk Anda');
  const r = await reprintOrder(o, body);
  await audit(req, 'reprint', o.id, body);
  res.json(await orderDTO(r));
});

transactionsRouter.post('/:id/resend-receipt', async (req, res) => {
  const o = await scopedOrder(req, req.params.id);
  if (!isPaidStatus(o.status)) throw new HttpError(400, 'Struk hanya untuk transaksi lunas');
  const k = await getKiosk(o.kiosk_id);
  const ok = await sendWhatsApp(o.phone, receiptMessage(o, k?.name ?? '-'));
  if (ok) await run('UPDATE orders SET receipt_sent = 1 WHERE id = ?', o.id);
  await audit(req, 'resend_receipt', o.id);
  res.json({ ok });
});

/** Catat kompensasi/refund manual untuk order gagal cetak */
transactionsRouter.post('/:id/resolve', async (req, res) => {
  const { note } = z.object({ note: z.string().min(1).max(300) }).parse(req.body);
  const o = await scopedOrder(req, req.params.id);
  await run('UPDATE orders SET failure_reason = ? WHERE id = ?', `Kompensasi: ${note}`, o.id);
  await audit(req, 'resolve', o.id, { note });
  res.json(await orderDTO((await getOrder(o.id))!));
});
