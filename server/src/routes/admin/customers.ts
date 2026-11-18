import ExcelJS from 'exceljs';
import { z } from 'zod';
import { config } from '../../config.js';
import { all, one, run } from '../../db.js';
import { createRouter } from '../../lib/router.js';
import { audit } from '../../lib/security.js';
import { HttpError, maskPhone, normalizePhone } from '../../lib/util.js';
import { orderDTOs } from '../../services/orders.js';
import type { CustomerRow, OrderRow } from '../../types.js';
import { PAID_IN } from './common.js';

export const customersRouter = createRouter();

const SEGMENT_SQL = `CASE
  WHEN c.blocked = 1 THEN 'diblokir'
  WHEN COALESCE(a.tx, 0) >= 10 THEN 'setia'
  WHEN c.last_seen < now() - interval '14 days' THEN 'tidak_aktif'
  WHEN COALESCE(a.tx, 0) <= 1 THEN 'baru'
  ELSE 'aktif' END`;

const BASE = `
  WITH a AS (
    SELECT phone, COUNT(*) tx, SUM(bw_pages + color_pages) pages, SUM(total) total, SUM(bw_pages) bw, SUM(color_pages) color,
      (ARRAY_AGG(kiosk_id ORDER BY created_at DESC))[1] last_kiosk
    FROM orders WHERE status IN ${PAID_IN} GROUP BY phone
  )
  SELECT c.*, COALESCE(a.tx, 0) AS tx, COALESCE(a.pages, 0) AS pages, COALESCE(a.total, 0) AS total, COALESCE(a.bw, 0) AS bw,
    COALESCE(a.color, 0) AS color, a.last_kiosk, ${SEGMENT_SQL} AS segment
  FROM customers c LEFT JOIN a ON a.phone = c.phone`;

interface CustomerAgg extends CustomerRow {
  tx: number;
  pages: number;
  total: number;
  bw: number;
  color: number;
  last_kiosk: number | null;
  segment: string;
}

const SEGMENT_LABEL: Record<string, string> = {
  setia: 'Pelanggan setia',
  aktif: 'Aktif',
  tidak_aktif: 'Tidak aktif 14 hari',
  baru: 'Baru',
  diblokir: 'Diblokir',
};

function preference(bw: number, color: number) {
  const t = bw + color;
  if (!t) return '-';
  const b = Math.round((bw / t) * 100);
  if (b === 100) return 'B/W 100%';
  if (b === 0) return 'Warna 100%';
  return b >= 50 ? `B/W ${b}%${100 - b >= 20 ? ` · Warna ${100 - b}%` : ''}` : `Warna ${100 - b}% · B/W ${b}%`;
}

function serialize(c: CustomerAgg) {
  return {
    phone: c.phone,
    phoneMasked: maskPhone(c.phone),
    transactions: c.tx,
    pages: c.pages,
    total: c.total,
    bwPages: c.bw,
    colorPages: c.color,
    preference: preference(c.bw, c.color),
    firstSeen: c.first_seen,
    lastSeen: c.last_seen,
    segment: c.segment,
    segmentLabel: SEGMENT_LABEL[c.segment] ?? c.segment,
    blocked: !!c.blocked,
    note: c.note,
    lastKioskId: c.last_kiosk,
  };
}

const SORTS: Record<string, string> = {
  total_desc: 'total DESC',
  tx_desc: 'tx DESC',
  pages_desc: 'pages DESC',
  last_desc: 'last_seen DESC',
  first_desc: 'first_seen DESC',
};

function query(q: Record<string, unknown>) {
  const where: string[] = [];
  const params: (string | number)[] = [];
  const search = String(q.q ?? '').slice(0, 20).replace(/\D/g, '').replace(/^62/, '0');
  if (search) {
    where.push('phone LIKE ?');
    params.push(`%${search}%`);
  }
  if (typeof q.segment === 'string' && q.segment !== 'all' && SEGMENT_LABEL[q.segment]) {
    where.push('segment = ?');
    params.push(q.segment);
  }
  if (q.kiosk && q.kiosk !== 'all' && Number.isInteger(Number(q.kiosk))) {
    where.push('last_kiosk = ?');
    params.push(Number(q.kiosk));
  }
  const sort = SORTS[String(q.sort)] ?? SORTS.total_desc;
  return { sql: `SELECT * FROM (${BASE}) t ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${sort}, phone`, params };
}

customersRouter.get('/', async (req, res) => {
  const page = Math.max(1, Math.min(100000, Number(req.query.page) || 1));
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 10));
  const { sql, params } = query(req.query);
  const total = (await one<{ n: number }>(`SELECT COUNT(*) n FROM (${sql}) x`, ...params))!.n;
  const items = (await all<CustomerAgg>(`${sql} LIMIT ? OFFSET ?`, ...params, pageSize, (page - 1) * pageSize)).map(serialize);

  const st = (await one<{ total: number; paid: number | null; pending: number | null; failed: number | null }>(
    `SELECT COUNT(*) total, SUM(CASE WHEN status IN ${PAID_IN} THEN 1 ELSE 0 END) paid,
       SUM(CASE WHEN status = 'pending_payment' THEN 1 ELSE 0 END) pending,
       SUM(CASE WHEN status IN ('print_failed','print_paused') THEN 1 ELSE 0 END) failed FROM orders`,
  ))!;
  const customers = (await one<{ n: number }>('SELECT COUNT(*) n FROM customers'))!.n;
  res.json({ items, page, pageSize, total, stats: { customers, transactions: st.total, paid: st.paid ?? 0, pending: st.pending ?? 0, failed: st.failed ?? 0 } });
});

customersRouter.get('/export.xlsx', async (req, res) => {
  const { sql, params } = query(req.query);
  const rows = (await all<CustomerAgg>(`${sql} LIMIT 100000`, ...params)).map(serialize);
  await audit(req, 'export_customers_xlsx', undefined, { rows: rows.length });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Pelanggan');
  ws.columns = [
    { header: 'No HP', key: 'phone', width: 16 },
    { header: 'Transaksi', key: 'transactions', width: 10 },
    { header: 'Total Halaman', key: 'pages', width: 14 },
    { header: 'Total Bayar', key: 'total', width: 14 },
    { header: 'Preferensi', key: 'preference', width: 22 },
    { header: 'Pertama', key: 'firstSeen', width: 20 },
    { header: 'Terakhir', key: 'lastSeen', width: 20 },
    { header: 'Segmen', key: 'segmentLabel', width: 18 },
    { header: 'Catatan', key: 'note', width: 30 },
  ];
  const fmt = (d: string) => new Date(d).toLocaleString('id-ID', { timeZone: config.timezone });
  rows.forEach((r) =>
    ws.addRow({ ...r, note: /^[=+\-@]/.test(r.note) ? `'${r.note}` : r.note, firstSeen: fmt(r.firstSeen), lastSeen: fmt(r.lastSeen) }),
  );
  ws.getRow(1).font = { bold: true };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="cetakin-pelanggan.xlsx"');
  await wb.xlsx.write(res);
  res.end();
});

function phoneParam(v: string) {
  const p = normalizePhone(v);
  if (!p) throw new HttpError(404, 'Pelanggan tidak ditemukan');
  return p;
}

customersRouter.get('/:phone', async (req, res) => {
  const c = await one<CustomerAgg>(`SELECT * FROM (${BASE}) t WHERE phone = ?`, phoneParam(req.params.phone));
  if (!c) throw new HttpError(404, 'Pelanggan tidak ditemukan');
  const fav = await one<{ letter: string; name: string }>(
    `SELECT k.letter, k.name FROM orders o JOIN kiosks k ON k.id = o.kiosk_id
     WHERE o.phone = ? AND o.status IN ${PAID_IN} GROUP BY k.id, k.letter, k.name ORDER BY COUNT(*) DESC LIMIT 1`,
    c.phone,
  );
  const orders = await orderDTOs(await all<OrderRow>('SELECT * FROM orders WHERE phone = ? ORDER BY created_at DESC LIMIT 10', c.phone), { fullPhone: true });
  res.json({ ...serialize(c), favoriteKiosk: fav ?? null, orders });
});

customersRouter.patch('/:phone', async (req, res) => {
  const body = z.object({ note: z.string().max(1000).optional(), blocked: z.boolean().optional() }).parse(req.body);
  const phone = phoneParam(req.params.phone);
  const c = await one<CustomerRow>('SELECT * FROM customers WHERE phone = ?', phone);
  if (!c) throw new HttpError(404, 'Pelanggan tidak ditemukan');
  if (body.note !== undefined) await run('UPDATE customers SET note = ? WHERE phone = ?', body.note, phone);
  if (body.blocked !== undefined) await run('UPDATE customers SET blocked = ? WHERE phone = ?', body.blocked, phone);
  await audit(req, body.blocked === undefined ? 'customer_note' : body.blocked ? 'customer_block' : 'customer_unblock', maskPhone(phone));
  res.json({ ok: true });
});
