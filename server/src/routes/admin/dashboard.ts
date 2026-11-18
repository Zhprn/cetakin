import type { Request } from 'express';
import ExcelJS from 'exceljs';
import { all, one, run } from '../../db.js';
import { createRouter } from '../../lib/router.js';
import { maskPhone } from '../../lib/util.js';
import { scopedKioskId } from '../../middleware/auth.js';
import { kioskMap, orderDTOs, serializeKiosk, serializeOrder } from '../../services/orders.js';
import type { KioskRow, OrderRow } from '../../types.js';
import { END_OF_DAY, isDate, localDate, PAID_IN, START_OF_DAY, tz } from './common.js';

export const dashboardRouter = createRouter();

type Period = 'daily' | 'weekly' | 'monthly';

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

function rangeFor(period: Period, date: string) {
  let from = date;
  let to = date;
  if (period === 'weekly') from = addDays(date, -6);
  if (period === 'monthly') {
    from = `${date.slice(0, 8)}01`;
    const d = new Date(`${from}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 1, 0);
    to = d.toISOString().slice(0, 10);
  }
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  const prevTo = addDays(from, -1);
  return { from, to, prevFrom: addDays(prevTo, -(days - 1)), prevTo, days };
}

/** Klausa batas kiosk untuk operator yang dibatasi ke satu kiosk */
function scope(req: Request, col = 'kiosk_id') {
  const k = scopedKioskId(req);
  return k === null ? { sql: '', params: [] as number[] } : { sql: ` AND ${col} = ?`, params: [k] };
}

const between = `created_at >= ${START_OF_DAY} AND created_at < ${END_OF_DAY}`;

async function stats(req: Request, from: string, to: string) {
  const sc = scope(req);
  const r = (await one<{ revenue: number | null; tx: number; bw: number | null; color: number | null; customers: number }>(
    `SELECT SUM(total) revenue, COUNT(*) tx, SUM(bw_pages) bw, SUM(color_pages) color, COUNT(DISTINCT phone) customers
     FROM orders WHERE status IN ${PAID_IN} AND ${between}${sc.sql}`,
    from,
    tz(),
    to,
    tz(),
    ...sc.params,
  ))!;
  const newCustomers = (await one<{ n: number }>(
    `SELECT COUNT(*) n FROM customers WHERE first_seen >= ${START_OF_DAY} AND first_seen < ${END_OF_DAY}`,
    from,
    tz(),
    to,
    tz(),
  ))!.n;
  return {
    revenue: r.revenue ?? 0,
    transactions: r.tx,
    pages: (r.bw ?? 0) + (r.color ?? 0),
    bwPages: r.bw ?? 0,
    colorPages: r.color ?? 0,
    customers: r.customers,
    newCustomers,
  };
}

const pct = (cur: number, prev: number) => (prev === 0 ? (cur > 0 ? 100 : 0) : Math.round(((cur - prev) / prev) * 100));

function parsePeriod(req: Request) {
  const period = (['daily', 'weekly', 'monthly'].includes(String(req.query.period)) ? req.query.period : 'daily') as Period;
  const date = isDate(req.query.date) ? req.query.date : localDate();
  return { period, date };
}

dashboardRouter.get('/', async (req, res) => {
  const { period, date } = parsePeriod(req);
  const range = rangeFor(period, date);
  const [cur, prev] = await Promise.all([stats(req, range.from, range.to), stats(req, range.prevFrom, range.prevTo)]);
  const sc = scope(req);

  let chart: { label: string; revenue: number; transactions: number }[] = [];
  if (period === 'daily') {
    const rows = await all<{ h: string; revenue: number; tx: number }>(
      `SELECT to_char(created_at AT TIME ZONE ?, 'HH24') h, SUM(total) revenue, COUNT(*) tx
       FROM orders WHERE status IN ${PAID_IN} AND ${between}${sc.sql} GROUP BY h`,
      tz(),
      range.from,
      tz(),
      range.to,
      tz(),
      ...sc.params,
    );
    const map = new Map(rows.map((r) => [Number(r.h), r]));
    const hours = rows.map((r) => Number(r.h));
    for (let h = Math.min(8, ...hours); h <= Math.max(18, ...hours); h++)
      chart.push({ label: String(h).padStart(2, '0'), revenue: map.get(h)?.revenue ?? 0, transactions: map.get(h)?.tx ?? 0 });
  } else {
    const rows = await all<{ d: string; revenue: number; tx: number }>(
      `SELECT to_char(created_at AT TIME ZONE ?, 'YYYY-MM-DD') d, SUM(total) revenue, COUNT(*) tx
       FROM orders WHERE status IN ${PAID_IN} AND ${between}${sc.sql} GROUP BY d`,
      tz(),
      range.from,
      tz(),
      range.to,
      tz(),
      ...sc.params,
    );
    const map = new Map(rows.map((r) => [r.d, r]));
    for (let i = 0; i < range.days; i++) {
      const key = addDays(range.from, i);
      const d = new Date(`${key}T00:00:00Z`);
      chart.push({
        label: period === 'weekly' ? d.toLocaleDateString('id-ID', { weekday: 'short', timeZone: 'UTC' }) : key.slice(8),
        revenue: map.get(key)?.revenue ?? 0,
        transactions: map.get(key)?.tx ?? 0,
      });
    }
  }

  const recent = await orderDTOs(
    await all<OrderRow>(`SELECT * FROM orders WHERE ${between}${sc.sql} ORDER BY created_at DESC LIMIT 8`, range.from, tz(), range.to, tz(), ...sc.params),
    { fullPhone: true },
  );

  const topCustomers = (
    await all<{ phone: string; tx: number; pages: number; total: number; first_seen: string; last_seen: string }>(
      `SELECT o.phone, COUNT(*) tx, SUM(bw_pages + color_pages) pages, SUM(total) total, MIN(c.first_seen) first_seen, MAX(c.last_seen) last_seen
       FROM orders o JOIN customers c ON c.phone = o.phone
       WHERE o.status IN ${PAID_IN} AND o.${between}${scope(req, 'o.kiosk_id').sql}
       GROUP BY o.phone ORDER BY total DESC LIMIT 5`,
      range.from,
      tz(),
      range.to,
      tz(),
      ...sc.params,
    )
  ).map((c) => ({ phone: c.phone, phoneMasked: maskPhone(c.phone), transactions: c.tx, pages: c.pages, total: c.total, firstSeen: c.first_seen, lastSeen: c.last_seen }));

  const kiosks = (await all<KioskRow>(`SELECT * FROM kiosks WHERE true${scope(req, 'id').sql} ORDER BY letter`, ...sc.params)).map(serializeKiosk);
  const active = await orderDTOs(
    await all<OrderRow>(`SELECT * FROM orders WHERE status IN ('printing','paid','print_paused')${sc.sql} ORDER BY paid_at`, ...sc.params),
  );

  res.json({
    period,
    date,
    range,
    stats: {
      ...cur,
      revenueChange: pct(cur.revenue, prev.revenue),
      transactionsChange: pct(cur.transactions, prev.transactions),
      pagesChange: pct(cur.pages, prev.pages),
    },
    chart,
    kiosks,
    activeJobs: active,
    recent,
    topCustomers,
  });
});

/** Export Excel ringkasan dashboard */
dashboardRouter.get('/export', async (req, res) => {
  const { period, date } = parsePeriod(req);
  const range = rangeFor(period, date);
  const s = await stats(req, range.from, range.to);
  const sc = scope(req);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Ringkasan');
  ws.addRows([
    ['Laporan Cetakin', `${range.from} s/d ${range.to}`],
    [],
    ['Pendapatan', s.revenue],
    ['Transaksi lunas', s.transactions],
    ['Halaman dicetak', s.pages],
    ['Halaman B/W', s.bwPages],
    ['Halaman warna', s.colorPages],
    ['Pelanggan unik', s.customers],
    ['Pelanggan baru', s.newCustomers],
  ]);
  ws.getColumn(1).width = 24;
  ws.getColumn(2).width = 24;
  const txs = wb.addWorksheet('Transaksi');
  txs.columns = [
    { header: 'Order', key: 'id', width: 12 },
    { header: 'Waktu', key: 'time', width: 20 },
    { header: 'No HP', key: 'phone', width: 16 },
    { header: 'Kiosk', key: 'kiosk', width: 8 },
    { header: 'Halaman', key: 'pages', width: 10 },
    { header: 'Jenis', key: 'type', width: 10 },
    { header: 'Total', key: 'total', width: 12 },
    { header: 'Status', key: 'status', width: 20 },
  ];
  const m = await kioskMap();
  for (const o of await all<OrderRow>(`SELECT * FROM orders WHERE ${between}${sc.sql} ORDER BY created_at`, range.from, tz(), range.to, tz(), ...sc.params)) {
    const d = serializeOrder(o, m, { fullPhone: true });
    txs.addRow({ id: d.id, time: new Date(d.createdAt).toLocaleString('id-ID', { timeZone: tz() }), phone: d.phone, kiosk: d.kiosk?.letter, pages: d.totalPages, type: d.printType, total: d.total, status: d.statusLabel });
  }
  txs.getRow(1).font = { bold: true };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="cetakin-dashboard-${range.from}_${range.to}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
});

/** Pencarian global di topbar */
dashboardRouter.get('/search', async (req, res) => {
  const q = String(req.query.q ?? '').trim().slice(0, 50);
  if (q.length < 2) return res.json({ orders: [], customers: [] });
  const digits = q.replace(/\D/g, '').replace(/^62/, '0');
  const sc = scope(req);
  const esc = (v: string) => v.replace(/[\\%_]/g, (x) => '\\' + x);
  const orders = await orderDTOs(
    await all<OrderRow>(
      `SELECT * FROM orders WHERE (id ILIKE ? ${digits.length >= 3 ? 'OR phone LIKE ?' : ''})${sc.sql} ORDER BY created_at DESC LIMIT 6`,
      `%${esc(q.replace(/^#/, ''))}%`,
      ...(digits.length >= 3 ? [`%${digits}%`] : []),
      ...sc.params,
    ),
    { fullPhone: true },
  );
  const customers =
    digits.length >= 3
      ? (await all<{ phone: string }>('SELECT phone FROM customers WHERE phone LIKE ? LIMIT 6', `%${digits}%`)).map((c) => ({ phone: c.phone, phoneMasked: maskPhone(c.phone) }))
      : [];
  res.json({ orders, customers });
});

dashboardRouter.get('/notifications', async (_req, res) => {
  const items = await all<{ id: number; type: string; title: string; body: string; order_id: string | null; read: number; created_at: string }>(
    'SELECT * FROM notifications ORDER BY created_at DESC LIMIT 30',
  );
  res.json({
    unread: (await one<{ n: number }>('SELECT COUNT(*) n FROM notifications WHERE read = 0'))!.n,
    items: items.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, orderId: n.order_id, read: !!n.read, createdAt: n.created_at })),
  });
});

dashboardRouter.post('/notifications/read', async (_req, res) => {
  await run('UPDATE notifications SET read = 1 WHERE read = 0');
  res.json({ ok: true });
});
