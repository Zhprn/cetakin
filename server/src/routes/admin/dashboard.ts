import ExcelJS from 'exceljs';
import { all, one, run } from '../../db.js';
import { createRouter } from '../../lib/router.js';
import { maskPhone } from '../../lib/util.js';
import { serializeKiosk, serializeOrder } from '../../services/orders.js';
import type { KioskRow, OrderRow } from '../../types.js';
import { dayEnd, dayStart, localDate, PAID_IN } from './common.js';

export const dashboardRouter = createRouter();

type Period = 'daily' | 'weekly' | 'monthly';

function rangeFor(period: Period, date: string) {
  const d = new Date(`${date}T00:00:00`);
  let from: Date;
  let to: Date;
  if (period === 'daily') {
    from = new Date(d);
    to = new Date(d);
  } else if (period === 'weekly') {
    to = new Date(d);
    from = new Date(d);
    from.setDate(from.getDate() - 6);
  } else {
    from = new Date(d.getFullYear(), d.getMonth(), 1);
    to = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  }
  const days = Math.round((to.getTime() - from.getTime()) / 86400000) + 1;
  const prevTo = new Date(from);
  prevTo.setDate(prevTo.getDate() - 1);
  const prevFrom = new Date(prevTo);
  prevFrom.setDate(prevFrom.getDate() - (days - 1));
  return { from: localDate(from), to: localDate(to), prevFrom: localDate(prevFrom), prevTo: localDate(prevTo), days };
}

function stats(from: string, to: string) {
  const r = one<{ revenue: number | null; tx: number; bw: number | null; color: number | null; customers: number }>(
    `SELECT SUM(total) revenue, COUNT(*) tx, SUM(bw_pages) bw, SUM(color_pages) color, COUNT(DISTINCT phone) customers
     FROM orders WHERE status IN ${PAID_IN} AND created_at >= ? AND created_at < ?`,
    dayStart(from),
    dayEnd(to),
  )!;
  const newCustomers = one<{ n: number }>(
    'SELECT COUNT(*) n FROM customers WHERE first_seen >= ? AND first_seen < ?',
    dayStart(from),
    dayEnd(to),
  )!.n;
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

dashboardRouter.get('/', (req, res) => {
  const period = (['daily', 'weekly', 'monthly'].includes(String(req.query.period)) ? req.query.period : 'daily') as Period;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date)) ? String(req.query.date) : localDate(new Date());
  const range = rangeFor(period, date);
  const cur = stats(range.from, range.to);
  const prev = stats(range.prevFrom, range.prevTo);

  // Grafik pendapatan
  let chart: { label: string; revenue: number; transactions: number }[];
  if (period === 'daily') {
    const rows = all<{ h: string; revenue: number; tx: number }>(
      `SELECT strftime('%H', created_at, 'localtime') h, SUM(total) revenue, COUNT(*) tx
       FROM orders WHERE status IN ${PAID_IN} AND created_at >= ? AND created_at < ? GROUP BY h`,
      dayStart(range.from),
      dayEnd(range.to),
    );
    const map = new Map(rows.map((r) => [Number(r.h), r]));
    const hours = rows.map((r) => Number(r.h));
    const start = Math.min(8, ...hours);
    const end = Math.max(18, ...hours);
    chart = [];
    for (let h = start; h <= end; h++)
      chart.push({ label: String(h).padStart(2, '0'), revenue: map.get(h)?.revenue ?? 0, transactions: map.get(h)?.tx ?? 0 });
  } else {
    const rows = all<{ d: string; revenue: number; tx: number }>(
      `SELECT date(created_at, 'localtime') d, SUM(total) revenue, COUNT(*) tx
       FROM orders WHERE status IN ${PAID_IN} AND created_at >= ? AND created_at < ? GROUP BY d`,
      dayStart(range.from),
      dayEnd(range.to),
    );
    const map = new Map(rows.map((r) => [r.d, r]));
    chart = [];
    const d = new Date(`${range.from}T00:00:00`);
    for (let i = 0; i < range.days; i++) {
      const key = localDate(d);
      chart.push({
        label: period === 'weekly' ? d.toLocaleDateString('id-ID', { weekday: 'short' }) : String(d.getDate()).padStart(2, '0'),
        revenue: map.get(key)?.revenue ?? 0,
        transactions: map.get(key)?.tx ?? 0,
      });
      d.setDate(d.getDate() + 1);
    }
  }

  const recent = all<OrderRow>(
    'SELECT * FROM orders WHERE created_at >= ? AND created_at < ? ORDER BY created_at DESC LIMIT 8',
    dayStart(range.from),
    dayEnd(range.to),
  ).map((o) => serializeOrder(o));

  const topCustomers = all<{ phone: string; tx: number; pages: number; total: number; first: string; last: string }>(
    `SELECT o.phone, COUNT(*) tx, SUM(bw_pages + color_pages) pages, SUM(total) total, c.first_seen first, c.last_seen last
     FROM orders o JOIN customers c ON c.phone = o.phone
     WHERE o.status IN ${PAID_IN} AND o.created_at >= ? AND o.created_at < ?
     GROUP BY o.phone ORDER BY total DESC LIMIT 5`,
    dayStart(range.from),
    dayEnd(range.to),
  ).map((c) => ({ phone: c.phone, phoneMasked: maskPhone(c.phone), transactions: c.tx, pages: c.pages, total: c.total, firstSeen: c.first, lastSeen: c.last }));

  const kiosks = all<KioskRow>('SELECT * FROM kiosks ORDER BY letter').map(serializeKiosk);
  const active = all<OrderRow>("SELECT * FROM orders WHERE status IN ('printing','paid','print_paused') ORDER BY paid_at").map((o) =>
    serializeOrder(o),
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
  const period = (['daily', 'weekly', 'monthly'].includes(String(req.query.period)) ? req.query.period : 'daily') as Period;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date)) ? String(req.query.date) : localDate(new Date());
  const range = rangeFor(period, date);
  const s = stats(range.from, range.to);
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
  const tx = wb.addWorksheet('Transaksi');
  tx.columns = [
    { header: 'Order', key: 'id', width: 12 },
    { header: 'Waktu', key: 'time', width: 20 },
    { header: 'No HP', key: 'phone', width: 16 },
    { header: 'Kiosk', key: 'kiosk', width: 8 },
    { header: 'Halaman', key: 'pages', width: 10 },
    { header: 'Jenis', key: 'type', width: 10 },
    { header: 'Total', key: 'total', width: 12 },
    { header: 'Status', key: 'status', width: 20 },
  ];
  for (const o of all<OrderRow>('SELECT * FROM orders WHERE created_at >= ? AND created_at < ? ORDER BY created_at', dayStart(range.from), dayEnd(range.to))) {
    const d = serializeOrder(o);
    tx.addRow({ id: d.id, time: new Date(d.createdAt).toLocaleString('id-ID'), phone: d.phone, kiosk: d.kiosk?.letter, pages: d.totalPages, type: d.printType, total: d.total, status: d.statusLabel });
  }
  tx.getRow(1).font = { bold: true };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="cetakin-dashboard-${range.from}_${range.to}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
});

/** Pencarian global di topbar */
dashboardRouter.get('/search', (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (q.length < 2) return res.json({ orders: [], customers: [] });
  const digits = q.replace(/\D/g, '').replace(/^62/, '0');
  const orders = all<OrderRow>(
    `SELECT * FROM orders WHERE id LIKE ? ${digits.length >= 3 ? 'OR phone LIKE ?' : ''} ORDER BY created_at DESC LIMIT 6`,
    `%${q.replace(/^#/, '').toUpperCase()}%`,
    ...(digits.length >= 3 ? [`%${digits}%`] : []),
  ).map((o) => serializeOrder(o));
  const customers =
    digits.length >= 3
      ? all<{ phone: string }>('SELECT phone FROM customers WHERE phone LIKE ? LIMIT 6', `%${digits}%`).map((c) => ({
          phone: c.phone,
          phoneMasked: maskPhone(c.phone),
        }))
      : [];
  res.json({ orders, customers });
});

dashboardRouter.get('/notifications', (_req, res) => {
  const items = all<{ id: number; type: string; title: string; body: string; order_id: string | null; read: number; created_at: string }>(
    'SELECT * FROM notifications ORDER BY created_at DESC LIMIT 30',
  );
  res.json({
    unread: one<{ n: number }>('SELECT COUNT(*) n FROM notifications WHERE read = 0')!.n,
    items: items.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, orderId: n.order_id, read: !!n.read, createdAt: n.created_at })),
  });
});

dashboardRouter.post('/notifications/read', (_req, res) => {
  run('UPDATE notifications SET read = 1 WHERE read = 0');
  res.json({ ok: true });
});
