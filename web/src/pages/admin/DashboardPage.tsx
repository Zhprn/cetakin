import { CalendarDays, Download, Printer } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button, Card, Input, Meter, SectionTitle, Segmented, StatCard, StatusBadge, Table, useToast } from '../../components/ui';
import { Link } from 'react-router-dom';
import { api, download } from '../../lib/api';
import { formatPhone, num, relativeDay, rupiah, shortDate, time, todayIso } from '../../lib/format';
import { useSocketEvent } from '../../lib/socket';
import type { Kiosk, Order, PrintProgress } from '../../types';
import { TransactionDetailModal } from './TransactionDetailModal';

type Period = 'daily' | 'weekly' | 'monthly';

interface DashboardData {
  range: { from: string; to: string };
  stats: {
    revenue: number;
    transactions: number;
    pages: number;
    bwPages: number;
    colorPages: number;
    customers: number;
    newCustomers: number;
    revenueChange: number;
    transactionsChange: number;
    pagesChange: number;
  };
  chart: { label: string; revenue: number; transactions: number }[];
  kiosks: Kiosk[];
  activeJobs: Order[];
  recent: Order[];
  topCustomers: { phone: string; phoneMasked: string; transactions: number; pages: number; total: number; firstSeen: string; lastSeen: string }[];
}

const PREV_LABEL: Record<Period, string> = { daily: 'kemarin', weekly: 'minggu lalu', monthly: 'bulan lalu' };

export default function DashboardPage() {
  const [period, setPeriod] = useState<Period>('daily');
  const [date, setDate] = useState(todayIso());
  const [data, setData] = useState<DashboardData | null>(null);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [detail, setDetail] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(() => {
    api.get<DashboardData>('/admin/dashboard', { period, date }).then(setData).catch((e: Error) => toast(e.message, 'err'));
  }, [period, date, toast]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000); // "Update tiap 30 dtk"
    return () => clearInterval(t);
  }, [load]);

  useSocketEvent<Order>('order:updated', () => load(), [load]);
  useSocketEvent<Kiosk>('kiosk:updated', (k) => setData((d) => (d ? { ...d, kiosks: d.kiosks.map((x) => (x.id === k.id ? k : x)) } : d)));
  useSocketEvent<PrintProgress>('print:progress', (p) => setProgress((x) => ({ ...x, [p.orderId]: p.printed })));

  const s = data?.stats;
  const change = (v: number) => `${v >= 0 ? '▲' : '▼'} ${Math.abs(v)}% vs ${PREV_LABEL[period]}`;

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Dashboard"
        sub="Semua kiosk · data real-time PT Cetakin Gralana Prima"
        actions={
          <>
            <Segmented
              value={period}
              onChange={setPeriod}
              options={[
                { value: 'daily', label: 'Harian' },
                { value: 'weekly', label: 'Mingguan' },
                { value: 'monthly', label: 'Bulanan' },
              ]}
            />
            <label className="relative">
              <CalendarDays className="pointer-events-none absolute left-3 top-2.5 h-5 w-5 text-muted" />
              <Input type="date" value={date} max={todayIso()} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-[10.625rem] pl-10" />
            </label>
            <Button onClick={() => download('/admin/dashboard/export', { period, date }, `cetakin-dashboard-${date}.xlsx`).catch((e) => toast(e.message, 'err'))}>
              <Download className="h-4 w-4" /> Export Excel
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-4 gap-4">
        <StatCard label="Pendapatan" value={s ? rupiah(s.revenue) : '…'} hint={s && change(s.revenueChange)} hintTone={s && s.revenueChange >= 0 ? 'up' : 'down'} />
        <StatCard label="Transaksi lunas" value={s ? num(s.transactions) : '…'} hint={s && change(s.transactionsChange)} hintTone={s && s.transactionsChange >= 0 ? 'up' : 'down'} />
        <StatCard label="Halaman dicetak" value={s ? num(s.pages) : '…'} hint={s && `B/W ${num(s.bwPages)} · Warna ${num(s.colorPages)}`} />
        <StatCard label="Pelanggan (no HP unik)" value={s ? num(s.customers) : '…'} hint={s && `${num(s.newCustomers)} pelanggan baru`} hintTone="up" />
      </div>

      <div className="grid grid-cols-[1fr_323px] gap-5">
        <Card className="p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">{period === 'daily' ? 'Pendapatan per jam' : 'Pendapatan per hari'}</h2>
            {data && (
              <span className="text-xs text-muted">
                {data.range.from === data.range.to ? shortDate(data.range.from) : `${shortDate(data.range.from)} – ${shortDate(data.range.to)}`}
              </span>
            )}
          </div>
          <div className="mt-4 h-[13.75rem]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.chart ?? []} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#eef1f6" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  width={48}
                  tick={{ fontSize: 10, fill: '#64748b' }}
                  tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}rb` : String(v))}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(47,107,255,.06)' }}
                  contentStyle={{ borderRadius: 12, border: '1px solid #e5e9f2', fontSize: 11 }}
                  formatter={(v: number, _n, item) => [`${rupiah(v)} · ${(item.payload as { transactions: number }).transactions} transaksi`, 'Pendapatan']}
                  labelFormatter={(l: string) => (period === 'daily' ? `Pukul ${l}:00` : l)}
                />
                <Bar dataKey="revenue" fill="var(--color-brand-500)" radius={[4, 4, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">Status printer</h2>
            <span className="text-xs text-muted">Update tiap 30 dtk</span>
          </div>
          <ul className="mt-4 space-y-4">
            {data?.kiosks.map((k) => (
              <li key={k.id} className="rounded-xl border border-line p-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm font-bold">
                    <Printer className="h-4 w-4 text-muted" /> {k.name}
                  </span>
                  <PrinterStatus k={k} />
                </div>
                <p className={`mt-1.5 text-xs ${k.paperPct <= 20 ? 'font-semibold text-red-600' : 'text-muted'}`}>
                  {k.paperPct <= 20
                    ? `Kertas ${k.paperPct}% · perlu isi ulang`
                    : `Kertas ${k.paperPct}% · Tinta B ${k.inkBlackPct}% · Warna ${k.inkColorPct}%`}
                </p>
                <div className="mt-2">
                  <Meter value={k.paperPct} />
                </div>
                {k.printerMessage && <p className="mt-1.5 text-xs text-red-600">{k.printerMessage}</p>}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {/* Progress per Unit */}
      <Card>
        <div className="flex items-center justify-between px-5 pt-5">
          <h2 className="font-bold">Progress per Unit</h2>
          <span className="text-xs text-muted">{data?.activeJobs.length ?? 0} pekerjaan aktif</span>
        </div>
        {data && data.activeJobs.length > 0 && (
          <div className="grid grid-cols-3 gap-3 px-5 pt-4">
            {data.activeJobs.map((o) => {
              const printed = progress[o.id] ?? o.pagesPrinted;
              return (
                <button key={o.id} onClick={() => setDetail(o.id)} className="rounded-xl border border-line p-3 text-left hover:bg-slate-50">
                  <div className="flex justify-between text-sm">
                    <b>
                      #{o.id} · Kiosk {o.kiosk?.letter}
                    </b>
                    <span className="font-semibold text-brand-700">
                      {printed}/{o.totalPages}
                    </span>
                  </div>
                  <div className="mt-2">
                    <Meter value={(printed / Math.max(1, o.totalPages)) * 100} tone="brand" />
                  </div>
                  <div className="mt-2">
                    <StatusBadge status={o.status} label={o.statusLabel} />
                  </div>
                </button>
              );
            })}
          </div>
        )}
        <div className="mt-3">
          <Table head={['Waktu', 'Order', 'No HP', 'Kiosk', 'Jenis', 'Halaman', 'Jumlah bayar', 'Status']} empty={data?.recent.length === 0}>
            {data?.recent.map((o) => (
              <tr key={o.id} onClick={() => setDetail(o.id)} className="cursor-pointer hover:bg-slate-50">
                <td className="px-4 py-3">{time(o.createdAt)}</td>
                <td className="px-4 py-3 font-semibold">#{o.id}</td>
                <td className="px-4 py-3">{formatPhone(o.phone)}</td>
                <td className="px-4 py-3">{o.kiosk?.letter}</td>
                <td className="px-4 py-3">{o.printType}</td>
                <td className="px-4 py-3">{o.totalPages}</td>
                <td className="px-4 py-3 font-semibold">{rupiah(o.total)}</td>
                <td className="px-4 py-3">
                  <StatusBadge status={o.status} label={o.statusLabel} />
                </td>
              </tr>
            ))}
          </Table>
        </div>
      </Card>

      {/* Database no HP */}
      <Card>
        <div className="flex items-center justify-between px-5 pt-5">
          <h2 className="font-bold">Database no HP</h2>
          <Link to="/admin/pelanggan" className="text-[0.8125rem] font-semibold text-brand-700 hover:underline">
            Lihat semua
          </Link>
        </div>
        <div className="mt-3">
          <Table head={['No HP', 'Jumlah transaksi', 'Total halaman', 'Total bayar', 'Kunjungan pertama', 'Terakhir']} empty={data?.topCustomers.length === 0}>
            {data?.topCustomers.map((c) => (
              <tr key={c.phone}>
                <td className="px-4 py-3 font-semibold">{formatPhone(c.phone)}</td>
                <td className="px-4 py-3">{c.transactions}</td>
                <td className="px-4 py-3">{num(c.pages)}</td>
                <td className="px-4 py-3 font-semibold">{rupiah(c.total)}</td>
                <td className="px-4 py-3">{shortDate(c.firstSeen)}</td>
                <td className="px-4 py-3">{relativeDay(c.lastSeen)}</td>
              </tr>
            ))}
          </Table>
        </div>
      </Card>

      <TransactionDetailModal orderId={detail} onClose={() => setDetail(null)} onChanged={load} />
    </div>
  );
}

export function PrinterStatus({ k }: { k: Kiosk }) {
  const map = {
    online: ['bg-emerald-50 text-emerald-700', 'bg-emerald-500', 'Online'],
    paused: ['bg-amber-50 text-amber-700', 'bg-amber-500', 'Dijeda'],
    offline: ['bg-slate-100 text-slate-600', 'bg-slate-400', 'Offline'],
    error: ['bg-red-50 text-red-700', 'bg-red-500', 'Error'],
  } as const;
  const [cls, dot, label] = map[k.printerStatus];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} /> {label}
    </span>
  );
}
