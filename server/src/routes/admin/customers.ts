import ExcelJS from 'exceljs';
import { z } from 'zod';
import { all, one, run } from '../../db.js';
import { createRouter } from '../../lib/router.js';
import { HttpError, maskPhone } from '../../lib/util.js';
import { serializeOrder } from '../../services/orders.js';
import type { CustomerRow, OrderRow } from '../../types.js';
import { PAID_IN } from './common.js';

export const customersRouter = createRouter();

const SEGMENT_SQL = `CASE
  WHEN c.blocked = 1 THEN 'diblokir'
  WHEN COALESCE(a.tx, 0) >= 10 THEN 'setia'
  WHEN c.last_seen < datetime('now', '-14 days') THEN 'tidak_aktif'
  WHEN COALESCE(a.tx, 0) <= 1 THEN 'baru'
  ELSE 'aktif' END`;

const BASE = `
  WITH a AS (
    SELECT phone, COUNT(*) tx, SUM(bw_pages + color_pages) pages, SUM(total) total, SUM(bw_pages) bw, SUM(color_pages) color,
      (SELECT kiosk_id FROM orders o2 WHERE o2.phone = o.phone ORDER BY o2.created_at DESC LIMIT 1) last_kiosk
    FROM orders o WHERE status IN ${PAID_IN} GROUP BY phone
  )
  SELECT c.*, COALESCE(a.tx, 0) tx, COALESCE(a.pages, 0) pages, COALESCE(a.total, 0) total, COALESCE(a.bw, 0) bw,
    COALESCE(a.color, 0) color, a.last_kiosk, ${SEGMENT_SQL} segment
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
  const search = String(q.q ?? '').replace(/\D/g, '').replace(/^62/, '0');
  if (search) {
    where.push('phone LIKE ?');
    params.push(`%${search}%`);
  }
  if (q.segment && q.segment !== 'all') {
    where.push('segment = ?');
    params.push(String(q.segment));
  }
  if (q.kiosk && q.kiosk !== 'all') {
    where.push('last_kiosk = ?');
    params.push(Number(q.kiosk));
  }
  const sort = SORTS[String(q.sort)] ?? SORTS.total_desc;
  return { sql: `SELECT * FROM (${BASE}) ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${sort}`, params };
}

customersRouter.get('/', (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 10));
  const { sql, params } = query(req.query);
  const total = one<{ n: number }>(`SELECT COUNT(*) n FROM (${sql})`, ...params)!.n;
  const items = all<CustomerAgg>(`${sql} LIMIT ? OFFSET ?`, ...params, pageSize, (page - 1) * pageSize).map(serialize);

  const st = one<{ total: number; paid: number; pending: number; failed: number }>(
    `SELECT COUNT(*) total, SUM(CASE WHEN status IN ${PAID_IN} THEN 1 ELSE 0 END) paid,
       SUM(CASE WHEN status = 'pending_payment' THEN 1 ELSE 0 END) pending,
       SUM(CASE WHEN status IN ('print_failed','print_paused') THEN 1 ELSE 0 END) failed FROM orders`,
  )!;
  const customers = one<{ n: number }>('SELECT COUNT(*) n FROM customers')!.n;
  res.json({ items, page, pageSize, total, stats: { customers, transactions: st.total, paid: st.paid ?? 0, pending: st.pending ?? 0, failed: st.failed ?? 0 } });
});

customersRouter.get('/export.xlsx', async (req, res) => {
  const { sql, params } = query(req.query);
  const rows = all<CustomerAgg>(sql, ...params).map(serialize);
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
  rows.forEach((r) =>
    ws.addRow({ ...r, firstSeen: new Date(r.firstSeen).toLocaleString('id-ID'), lastSeen: new Date(r.lastSeen).toLocaleString('id-ID') }),
  );
  ws.getRow(1).font = { bold: true };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="cetakin-pelanggan.xlsx"');
  await wb.xlsx.write(res);
  res.end();
});

customersRouter.get('/:phone', (req, res) => {
  const c = one<CustomerAgg>(`SELECT * FROM (${BASE}) WHERE phone = ?`, req.params.phone);
  if (!c) throw new HttpError(404, 'Pelanggan tidak ditemukan');
  const fav = one<{ letter: string; name: string }>(
    `SELECT k.letter, k.name, COUNT(*) n FROM orders o JOIN kiosks k ON k.id = o.kiosk_id
     WHERE o.phone = ? AND o.status IN ${PAID_IN} GROUP BY k.id ORDER BY n DESC LIMIT 1`,
    c.phone,
  );
  const orders = all<OrderRow>('SELECT * FROM orders WHERE phone = ? ORDER BY created_at DESC LIMIT 10', c.phone).map((o) => serializeOrder(o));
  res.json({ ...serialize(c), favoriteKiosk: fav ?? null, orders });
});

customersRouter.patch('/:phone', (req, res) => {
  const body = z.object({ note: z.string().max(1000).optional(), blocked: z.boolean().optional() }).parse(req.body);
  const c = one<CustomerRow>('SELECT * FROM customers WHERE phone = ?', req.params.phone);
  if (!c) throw new HttpError(404, 'Pelanggan tidak ditemukan');
  if (body.note !== undefined) run('UPDATE customers SET note = ? WHERE phone = ?', body.note, c.phone);
  if (body.blocked !== undefined) run('UPDATE customers SET blocked = ? WHERE phone = ?', body.blocked, c.phone);
  res.json({ ok: true });
});
