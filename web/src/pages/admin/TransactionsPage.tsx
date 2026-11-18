import { BarChart3, CreditCard, FileClock, FileX2, Search, Share, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Card, Field, Input, Pagination, SectionTitle, Select, StatCard, StatusBadge, Table, useToast } from '../../components/ui';
import { api, download } from '../../lib/api';
import { dateTime, formatPhone, num, rupiah } from '../../lib/format';
import { useSocketEvent } from '../../lib/socket';
import type { Kiosk, Order } from '../../types';
import { TransactionDetailModal } from './TransactionDetailModal';

interface ListResponse {
  items: Order[];
  page: number;
  pageSize: number;
  total: number;
  stats: { total: number; paid: number; pending: number; failed: number; amount: number };
  methods: string[];
}

const firstOfMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
};

export default function TransactionsPage() {
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState({
    q: params.get('q') ?? '',
    from: params.get('q') ? '' : firstOfMonth(),
    to: '',
    kiosk: 'all',
    status: 'all',
    type: 'all',
    method: 'all',
  });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListResponse | null>(null);
  const [kiosks, setKiosks] = useState<Kiosk[]>([]);
  const detail = params.get('detail');
  const toast = useToast();

  const load = useCallback(() => {
    api.get<ListResponse>('/admin/transactions', { ...filters, page, pageSize: 10 }).then(setData).catch((e: Error) => toast(e.message, 'err'));
  }, [filters, page, toast]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => {
    api.get<Kiosk[]>('/admin/kiosks').then(setKiosks).catch(() => {});
  }, []);
  useEffect(() => {
    const q = params.get('q');
    if (q !== null) setFilters((f) => ({ ...f, q, from: '' }));
  }, [params]);
  useSocketEvent<Order>('order:updated', () => load(), [load]);

  const set = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setPage(1);
    setFilters((f) => ({ ...f, [k]: e.target.value }));
  };
  const openDetail = (id: string | null) => {
    const p = new URLSearchParams(params);
    if (id) p.set('detail', id);
    else p.delete('detail');
    setParams(p, { replace: true });
  };
  const exp = (fmt: 'xlsx' | 'pdf') =>
    download(`/admin/transactions/export.${fmt}`, filters, `cetakin-transaksi.${fmt}`).catch((e: Error) => toast(e.message, 'err'));

  const st = data?.stats;
  return (
    <div className="space-y-6">
      <SectionTitle
        title="Transaksi"
        sub="Semua transaksi dari seluruh kiosk"
        actions={
          <>
            <Button onClick={() => exp('xlsx')}>
              <Share className="h-4 w-4" /> Export Excel
            </Button>
            <Button variant="outline" onClick={() => exp('pdf')}>
              Export Pdf
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-5 gap-4">
        <StatCard icon={<BarChart3 className="h-5 w-5" />} label="Total transaksi" value={st ? num(st.total) : '…'} />
        <StatCard icon={<CreditCard className="h-5 w-5" />} label="Lunas" value={st ? num(st.paid) : '…'} />
        <StatCard icon={<FileClock className="h-5 w-5" />} label="Menunggu bayar" value={st ? num(st.pending) : '…'} />
        <StatCard icon={<FileX2 className="h-5 w-5" />} label="Gagal cetak" value={st ? num(st.failed) : '…'} />
        <StatCard icon={<Wallet className="h-5 w-5" />} label="Total nominal" value={st ? rupiah(st.amount) : '…'} />
      </div>

      <Card>
        <div className="grid grid-cols-[1.4fr_1fr_1fr_1fr_1fr_1fr_1fr] gap-3 p-5">
          <Field label="Cari">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-5 w-5 text-slate-400" />
              <Input value={filters.q} onChange={set('q')} placeholder="No HP / no order" className="pl-10" />
            </div>
          </Field>
          <Field label="Dari tanggal">
            <Input type="date" value={filters.from} onChange={set('from')} />
          </Field>
          <Field label="Sampai">
            <Input type="date" value={filters.to} onChange={set('to')} />
          </Field>
          <Field label="Kiosk">
            <Select value={filters.kiosk} onChange={set('kiosk')}>
              <option value="all">Semua Kiosk</option>
              {kiosks.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status">
            <Select value={filters.status} onChange={set('status')}>
              <option value="all">Semua Status</option>
              <option value="paid_all">Lunas (semua)</option>
              <option value="printed">Lunas · tercetak</option>
              <option value="printing">Sedang mencetak</option>
              <option value="print_paused">Tertunda</option>
              <option value="print_failed">Gagal cetak</option>
              <option value="pending_payment">Menunggu bayar</option>
              <option value="expired">Kedaluwarsa</option>
              <option value="cancelled">Dibatalkan</option>
            </Select>
          </Field>
          <Field label="Jenis cetak">
            <Select value={filters.type} onChange={set('type')}>
              <option value="all">Semua</option>
              <option value="bw">B/W</option>
              <option value="color">Warna</option>
              <option value="mixed">Campuran</option>
            </Select>
          </Field>
          <Field label="Metode bayar">
            <Select value={filters.method} onChange={set('method')}>
              <option value="all">Semua</option>
              {data?.methods.map((m) => (
                <option key={m} value={m}>
                  QRIS · {m}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>

      <div>
        <Table head={['Order', 'Waktu', 'No HP', 'Kiosk', 'File', 'Halaman', 'Jenis', 'Total', 'Metode', 'Status', '']} empty={data?.items.length === 0}>
          {data?.items.map((o) => (
            <tr key={o.id} className="hover:bg-slate-50">
              <td className="font-semibold">#{o.id}</td>
              <td>{dateTime(o.createdAt)}</td>
              <td>{formatPhone(o.phone)}</td>
              <td>{o.kiosk?.letter}</td>
              <td title={o.fileNames}>{o.fileNames ? o.fileNames.split(', ').length : 0}</td>
              <td>{o.totalPages}</td>
              <td>{o.printType}</td>
              <td className="font-semibold">{rupiah(o.total)}</td>
              <td title={o.paymentChannel ?? undefined}>{o.paidAt ? (o.paymentMethod ?? 'QRIS') : '-'}</td>
              <td>
                <StatusBadge status={o.status} label={o.statusLabel} />
              </td>
              <td>
                <Button variant="outline" size="sm" className="h-7 rounded-md border-[#9b9da7] px-4 text-[13px] hover:border-magenta hover:bg-magenta hover:text-white" onClick={() => openDetail(o.id)}>
                  Detail
                </Button>
              </td>
            </tr>
          ))}
        </Table>
        {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </div>

      <TransactionDetailModal orderId={detail} onClose={() => openDetail(null)} onChanged={load} />
    </div>
  );
}
