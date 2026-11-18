import { CalendarDays, Share } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, Input, Meter, SectionTitle, Segmented, StatCard, StatusBadge, Table, useToast } from '../../components/ui';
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
  const change = (v: number) => `${Math.abs(v)}% vs ${PREV_LABEL[period]}`;
  // Batang yang disorot (gradasi): jam/hari sekarang, sesuai desain
  const nowLabel = period === 'daily' ? String(new Date().getHours()).padStart(2, '0') : null;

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
              <Input type="date" value={date} max={todayIso()} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-[170px] pl-10" />
            </label>
            <Button onClick={() => download('/admin/dashboard/export', { period, date }, `cetakin-dashboard-${date}.xlsx`).catch((e) => toast(e.message, 'err'))}>
              <Share className="h-4 w-4" /> Export Excel
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-4 gap-4">
        <StatCard label="Pendapatan" value={s ? rupiah(s.revenue) : '…'} hint={s && change(s.revenueChange)} hintTone={s && s.revenueChange >= 0 ? 'up' : 'down'} />
        <StatCard label="Transaksi lunas" value={s ? num(s.transactions) : '…'} hint={s && change(s.transactionsChange)} hintTone={s && s.transactionsChange >= 0 ? 'up' : 'down'} />
        <StatCard label="Halaman dicetak" value={s ? num(s.pages) : '…'} hint={s && (<span className="text-[#5b5e6a]">B/W {num(s.bwPages)} <span className="ml-1.5 text-magenta">Warna {num(s.colorPages)}</span></span>)} />
        <StatCard label="Pelanggan (no HP unik)" value={s ? num(s.customers) : '…'} hint={s && `${num(s.newCustomers)} pelanggan baru`} hintTone="up" />
      </div>

      <div className="grid grid-cols-[1fr_323px] gap-5">
        <Card className="p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-semibold">{period === 'daily' ? 'Pendapatan per jam' : 'Pendapatan per hari'}</h2>
            {data && (
              <span className="flex items-center gap-2 text-[12px] font-semibold text-sky-600">
                <span className="h-2 w-2 rounded-full bg-sky-600" /> Pendapatan
                <span className="font-normal text-muted">
                  · {data.range.from === data.range.to ? shortDate(data.range.from) : `${shortDate(data.range.from)} – ${shortDate(data.range.to)}`}
                </span>
              </span>
            )}
          </div>
          <div className="mt-6 h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.chart ?? []} margin={{ top: 4, right: 0, left: 0, bottom: 0 }} barCategoryGap="18%">
                <defs>
                  <linearGradient id="bar-now" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4AA1DB" />
                    <stop offset="100%" stopColor="#D32F7D" />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  dy={10}
                  tick={(props: { x: number; y: number; payload: { value: string } }) => (
                    <text x={props.x} y={props.y} textAnchor="middle" fontSize={12} fill={props.payload.value === nowLabel ? '#13141c' : '#6b6e7a'} fontWeight={props.payload.value === nowLabel ? 600 : 400}>
                      {props.payload.value}
                    </text>
                  )}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(74,161,219,.08)' }}
                  contentStyle={{ borderRadius: 12, border: '1px solid #e5e9f2', fontSize: 13 }}
                  formatter={(v: number, _n, item) => [`${rupiah(v)} · ${(item.payload as { transactions: number }).transactions} transaksi`, 'Pendapatan']}
                  labelFormatter={(l: string) => (period === 'daily' ? `Pukul ${l}:00` : l)}
                />
                <Bar dataKey="revenue" radius={[4, 4, 0, 0]} maxBarSize={54} minPointSize={2} isAnimationActive={false}>
                  {(data?.chart ?? []).map((c) => (
                    <Cell key={c.label} fill={c.label === nowLabel ? 'url(#bar-now)' : '#4AA1DB'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px]">Status printer</h2>
            <span className="text-xs text-muted">Update tiap 30 dtk</span>
          </div>
          <ul className="mt-4 space-y-4">
            {data?.kiosks.map((k) => (
              <li key={k.id} className="rounded-lg border border-sky-600 px-2 py-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[14px]">{k.name}</span>
                  <PrinterStatus k={k} />
                </div>
                <p className={`mt-1 text-[11px] ${k.paperPct <= 20 ? 'text-magenta' : 'text-[#9b9da7]'}`}>
                  {k.paperPct <= 20
                    ? `Kertas ${k.paperPct}% · perlu isi ulang`
                    : `Kertas ${k.paperPct}% · Tinta B ${k.inkBlackPct}% · Warna ${k.inkColorPct}%`}
                </p>
                {k.printerMessage && <p className="mt-1.5 text-xs text-red-600">{k.printerMessage}</p>}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {/* Progress per Unit */}
      <section>
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-semibold">Progress per Unit</h2>
          <span className="text-[13px] text-muted">{data?.activeJobs.length ?? 0} pekerjaan aktif</span>
        </div>
        {data && data.activeJobs.length > 0 && (
          <div className="grid grid-cols-3 gap-3 pt-4">
            {data.activeJobs.map((o) => {
              const printed = progress[o.id] ?? o.pagesPrinted;
              return (
                <button key={o.id} onClick={() => setDetail(o.id)} className="rounded-xl border border-line bg-white p-3 text-left hover:bg-slate-50">
                  <div className="flex justify-between text-sm">
                    <b>
                      #{o.id} · Kiosk {o.kiosk?.letter}
                    </b>
                    <span className="font-semibold text-magenta">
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
        <div className="mt-4">
          <Table head={['Waktu', 'Order', 'No HP', 'Kiosk', 'Jenis', 'Halaman', 'Jumlah bayar', 'Status']} empty={data?.recent.length === 0}>
            {data?.recent.map((o) => (
              <tr key={o.id} onClick={() => setDetail(o.id)} className="cursor-pointer hover:bg-slate-50">
                <td>{time(o.createdAt)}</td>
                <td className="font-semibold">#{o.id}</td>
                <td>{formatPhone(o.phone)}</td>
                <td>{o.kiosk?.letter}</td>
                <td>{o.printType}</td>
                <td>{o.totalPages}</td>
                <td className="font-semibold">{rupiah(o.total)}</td>
                <td>
                  <StatusBadge status={o.status} label={o.statusLabel} />
                </td>
              </tr>
            ))}
          </Table>
        </div>
      </section>

      {/* Database no HP */}
      <section>
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-semibold">Database no HP</h2>
          <Link to="/admin/pelanggan" className="inline-flex h-10 items-center rounded-xl border border-line bg-white px-4 text-[14px] text-[#5b5e6a] hover:bg-slate-50">
            Lihat semua
          </Link>
        </div>
        <div className="mt-4">
          <Table head={['No HP', 'Jumlah transaksi', 'Total halaman', 'Total bayar', 'Kunjungan pertama', 'Terakhir']} empty={data?.topCustomers.length === 0}>
            {data?.topCustomers.map((c) => (
              <tr key={c.phone}>
                <td className="font-semibold">{formatPhone(c.phone)}</td>
                <td>{c.transactions}</td>
                <td>{num(c.pages)}</td>
                <td className="font-semibold">{rupiah(c.total)}</td>
                <td>{shortDate(c.firstSeen)}</td>
                <td>{relativeDay(c.lastSeen)}</td>
              </tr>
            ))}
          </Table>
        </div>
      </section>

      <TransactionDetailModal orderId={detail} onClose={() => setDetail(null)} onChanged={load} />
    </div>
  );
}

export function PrinterStatus({ k }: { k: Kiosk }) {
  const map = {
    online: ['green', 'Online'],
    paused: ['amber', 'Dijeda'],
    offline: ['slate', 'Offline'],
    error: ['red', 'Error'],
  } as const;
  const [tone, label] = map[k.printerStatus];
  return <Badge tone={tone}>{label}</Badge>;
}
