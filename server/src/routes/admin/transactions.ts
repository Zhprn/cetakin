import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { all, one, run } from '../../db.js';
import { createRouter } from '../../lib/router.js';
import { HttpError, rupiah } from '../../lib/util.js';
import { getKiosk, getOrder, reprintOrder, serializeOrder } from '../../services/orders.js';
import { receiptMessage, sendWhatsApp } from '../../services/whatsapp.js';
import type { DocumentRow, OrderRow } from '../../types.js';
import { buildTxFilter, PAID_IN } from './common.js';

export const transactionsRouter = createRouter();

const SORTS: Record<string, string> = {
  newest: 'o.created_at DESC',
  oldest: 'o.created_at ASC',
  total_desc: 'o.total DESC',
  pages_desc: '(o.bw_pages + o.color_pages) DESC',
};

transactionsRouter.get('/', (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 10));
  const f = buildTxFilter(req.query);
  const sort = SORTS[String(req.query.sort)] ?? SORTS.newest;

  const total = one<{ n: number }>(`SELECT COUNT(*) n FROM orders o ${f.where}`, ...f.params)!.n;
  const rows = all<OrderRow>(`SELECT o.* FROM orders o ${f.where} ORDER BY ${sort} LIMIT ? OFFSET ?`, ...f.params, pageSize, (page - 1) * pageSize);

  // Statistik mengikuti filter (kecuali status) agar kartu tetap informatif
  const fs = buildTxFilter(req.query, { ignoreStatus: true });
  const st = one<{ total: number; paid: number; pending: number; failed: number; amount: number | null }>(
    `SELECT COUNT(*) total,
       SUM(CASE WHEN o.status IN ${PAID_IN} THEN 1 ELSE 0 END) paid,
       SUM(CASE WHEN o.status = 'pending_payment' THEN 1 ELSE 0 END) pending,
       SUM(CASE WHEN o.status IN ('print_failed','print_paused') THEN 1 ELSE 0 END) failed,
       SUM(CASE WHEN o.status IN ${PAID_IN} THEN o.total ELSE 0 END) amount
     FROM orders o ${fs.where}`,
    ...fs.params,
  )!;
  const methods = all<{ m: string }>("SELECT DISTINCT payment_channel m FROM orders WHERE payment_channel IS NOT NULL ORDER BY m").map((r) => r.m);

  res.json({
    items: rows.map((o) => serializeOrder(o)),
    page,
    pageSize,
    total,
    stats: { total: st.total, paid: st.paid ?? 0, pending: st.pending ?? 0, failed: st.failed ?? 0, amount: st.amount ?? 0 },
    methods,
  });
});

transactionsRouter.get('/export.xlsx', async (req, res) => {
  const f = buildTxFilter(req.query);
  const rows = all<OrderRow>(`SELECT o.* FROM orders o ${f.where} ORDER BY o.created_at DESC`, ...f.params);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Transaksi');
  ws.columns = [
    { header: 'Order', key: 'id', width: 12 },
    { header: 'Print Job', key: 'job', width: 12 },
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
    { header: 'Ref', key: 'ref', width: 16 },
    { header: 'Status', key: 'status', width: 20 },
  ];
  for (const o of rows) {
    const d = serializeOrder(o);
    ws.addRow({
      id: d.id,
      job: d.printJobId,
      time: new Date(d.createdAt).toLocaleString('id-ID'),
      phone: d.phone,
      kiosk: d.kiosk?.letter,
      files: d.fileNames,
      bw: d.bwPages,
      color: d.colorPages,
      type: d.printType,
      discount: d.discount,
      fee: d.serviceFee,
      total: d.total,
      method: [d.paymentMethod, d.paymentChannel].filter(Boolean).join(' · '),
      ref: d.paymentRef,
      status: d.statusLabel,
    });
  }
  ws.getRow(1).font = { bold: true };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="cetakin-transaksi.xlsx"');
  await wb.xlsx.write(res);
  res.end();
});

transactionsRouter.get('/export.pdf', (req, res) => {
  const f = buildTxFilter(req.query);
  const rows = all<OrderRow>(`SELECT o.* FROM orders o ${f.where} ORDER BY o.created_at DESC LIMIT 2000`, ...f.params);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="cetakin-transaksi.pdf"');
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32 });
  doc.pipe(res);
  doc.fontSize(16).text('Laporan Transaksi Cetakin', { continued: false });
  doc.fontSize(9).fillColor('#555').text(`Dicetak ${new Date().toLocaleString('id-ID')} · ${rows.length} transaksi`);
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
    if (doc.y > doc.page.height - 40) {
      doc.addPage();
    }
  };
  drawRow(cols.map((c) => c[0]), true);
  let sum = 0;
  for (const o of rows) {
    const d = serializeOrder(o);
    if (PAID_IN.includes(`'${o.status}'`)) sum += o.total;
    drawRow([
      d.id,
      new Date(d.createdAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }),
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

transactionsRouter.get('/:id', (req, res) => {
  const o = getOrder(req.params.id);
  if (!o) throw new HttpError(404, 'Order tidak ditemukan');
  const docs = all<DocumentRow>('SELECT * FROM documents WHERE session_id = ?', o.session_id ?? '');
  const k = getKiosk(o.kiosk_id);
  res.json({
    ...serializeOrder(o),
    kioskName: k?.name,
    documents: docs.map((d) => ({ id: d.id, name: d.original_name, pages: d.pages, kind: d.kind, deleted: !!d.deleted })),
    filesAvailable: docs.length > 0 && docs.every((d) => !d.deleted),
  });
});

/** Recovery / cetak ulang, opsional dialihkan ke kiosk lain */
transactionsRouter.post('/:id/reprint', (req, res) => {
  const body = z.object({ kioskId: z.number().int().optional(), fromStart: z.boolean().optional() }).parse(req.body ?? {});
  res.json(serializeOrder(reprintOrder(req.params.id, body)));
});

transactionsRouter.post('/:id/resend-receipt', async (req, res) => {
  const o = getOrder(req.params.id);
  if (!o) throw new HttpError(404, 'Order tidak ditemukan');
  if (!PAID_IN.includes(`'${o.status}'`)) throw new HttpError(400, 'Struk hanya untuk transaksi lunas');
  const k = getKiosk(o.kiosk_id);
  const ok = await sendWhatsApp(o.phone, receiptMessage(o, k?.name ?? '-'));
  if (ok) run('UPDATE orders SET receipt_sent = 1 WHERE id = ?', o.id);
  res.json({ ok });
});

/** Tandai kompensasi/refund manual untuk order gagal cetak */
transactionsRouter.post('/:id/resolve', (req, res) => {
  const { note } = z.object({ note: z.string().min(1) }).parse(req.body);
  const o = getOrder(req.params.id);
  if (!o) throw new HttpError(404, 'Order tidak ditemukan');
  run('UPDATE orders SET failure_reason = ? WHERE id = ?', `Kompensasi: ${note}`, o.id);
  res.json(serializeOrder(getOrder(o.id)!));
});
