import { Ban, Download, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, Field, Input, Modal, Pagination, SectionTitle, Select, StatCard, StatusBadge, Table, useDialog, useToast } from '../../components/ui';
import { api, download } from '../../lib/api';
import { formatPhone, num, relativeDay, rupiah, shortDate } from '../../lib/format';
import type { Customer, Kiosk, Order } from '../../types';

interface ListResponse {
  items: Customer[];
  page: number;
  pageSize: number;
  total: number;
  stats: { customers: number; transactions: number; paid: number; pending: number; failed: number };
}

const SEG_TONE: Record<Customer['segment'], 'violet' | 'green' | 'amber' | 'blue' | 'red'> = {
  setia: 'violet',
  aktif: 'green',
  tidak_aktif: 'amber',
  baru: 'blue',
  diblokir: 'red',
};

export default function CustomersPage() {
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState({ q: '', segment: 'all', kiosk: 'all', sort: 'total_desc' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListResponse | null>(null);
  const [kiosks, setKiosks] = useState<Kiosk[]>([]);
  const detail = params.get('detail');
  const toast = useToast();

  const load = useCallback(() => {
    api.get<ListResponse>('/admin/customers', { ...filters, page, pageSize: 10 }).then(setData).catch((e: Error) => toast(e.message, 'err'));
  }, [filters, page, toast]);
  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => {
    api.get<Kiosk[]>('/admin/kiosks').then(setKiosks).catch(() => {});
  }, []);

  const set = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setPage(1);
    setFilters((f) => ({ ...f, [k]: e.target.value }));
  };
  const openDetail = (phone: string | null) => {
    const p = new URLSearchParams(params);
    if (phone) p.set('detail', phone);
    else p.delete('detail');
    setParams(p, { replace: true });
  };

  const st = data?.stats;
  return (
    <div className="space-y-6">
      <SectionTitle
        title="Database pelanggan"
        sub="Diambil dari no HP yang diinput di kiosk"
        actions={
          <Button onClick={() => download('/admin/customers/export.xlsx', filters, 'cetakin-pelanggan.xlsx').catch((e: Error) => toast(e.message, 'err'))}>
            <Download className="h-4 w-4" /> Export Excel
          </Button>
        }
      />
      <div className="grid grid-cols-4 gap-4">
        <StatCard label="Total transaksi" value={st ? num(st.transactions) : '…'} hint={st && `${num(st.customers)} pelanggan terdaftar`} />
        <StatCard label="Lunas" value={st ? num(st.paid) : '…'} />
        <StatCard label="Menunggu bayar" value={st ? num(st.pending) : '…'} />
        <StatCard label="Gagal cetak" value={st ? num(st.failed) : '…'} />
      </div>

      <Card>
        <div className="grid grid-cols-4 gap-3 p-5">
          <Field label="Cari no HP">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-5 w-5 text-slate-400" />
              <Input value={filters.q} onChange={set('q')} placeholder="08...." className="pl-10" inputMode="numeric" />
            </div>
          </Field>
          <Field label="Segmen">
            <Select value={filters.segment} onChange={set('segment')}>
              <option value="all">Semua segmen</option>
              <option value="setia">Pelanggan setia</option>
              <option value="aktif">Aktif</option>
              <option value="baru">Baru</option>
              <option value="tidak_aktif">Tidak aktif 14 hari</option>
              <option value="diblokir">Diblokir</option>
            </Select>
          </Field>
          <Field label="Kiosk terakhir">
            <Select value={filters.kiosk} onChange={set('kiosk')}>
              <option value="all">Semua kiosk</option>
              {kiosks.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Urutkan">
            <Select value={filters.sort} onChange={set('sort')}>
              <option value="total_desc">Total bayar tertinggi</option>
              <option value="tx_desc">Transaksi terbanyak</option>
              <option value="pages_desc">Halaman terbanyak</option>
              <option value="last_desc">Terakhir datang</option>
              <option value="first_desc">Pelanggan terbaru</option>
            </Select>
          </Field>
        </div>
        <Table head={['No HP', 'Transaksi', 'Total Halaman', 'Total bayar', 'Preferensi', 'Pertama', 'Terakhir', 'Segmen']} empty={data?.items.length === 0}>
          {data?.items.map((c) => (
            <tr key={c.phone} onClick={() => openDetail(c.phone)} className="cursor-pointer hover:bg-slate-50">
              <td className="px-4 py-3 font-semibold">{formatPhone(c.phone)}</td>
              <td className="px-4 py-3">{c.transactions}</td>
              <td className="px-4 py-3">{num(c.pages)}</td>
              <td className="px-4 py-3 font-semibold">{rupiah(c.total)}</td>
              <td className="px-4 py-3">{c.preference}</td>
              <td className="whitespace-nowrap px-4 py-3">{shortDate(c.firstSeen)}</td>
              <td className="whitespace-nowrap px-4 py-3">{relativeDay(c.lastSeen)}</td>
              <td className="px-4 py-3">
                <Badge tone={SEG_TONE[c.segment]}>{c.segmentLabel}</Badge>
              </td>
            </tr>
          ))}
        </Table>
        {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
        <p className="px-4 pb-4 text-xs text-muted">Klik baris untuk membuka detail pelanggan.</p>
      </Card>

      <CustomerDetailModal phone={detail} onClose={() => openDetail(null)} onChanged={load} />
    </div>
  );
}

interface CustomerDetail extends Customer {
  favoriteKiosk: { letter: string; name: string } | null;
  orders: Order[];
}

function CustomerDetailModal({ phone, onClose, onChanged }: { phone: string | null; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = useState<CustomerDetail | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const dialog = useDialog();

  useEffect(() => {
    if (!phone) return setD(null);
    api
      .get<CustomerDetail>(`/admin/customers/${phone}`)
      .then((x) => {
        setD(x);
        setNote(x.note);
      })
      .catch((e: Error) => toast(e.message, 'err'));
  }, [phone, toast]);

  const patch = async (body: { note?: string; blocked?: boolean }, msg: string) => {
    if (!d) return;
    setSaving(true);
    try {
      await api.patch(`/admin/customers/${d.phone}`, body);
      setD({ ...d, ...body });
      toast(msg);
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={!!phone} onClose={onClose} title={`Detail pelanggan ${d ? formatPhone(d.phone) : ''}`} sub={d && <Badge tone={SEG_TONE[d.segment]}>{d.blocked ? 'Diblokir' : d.segmentLabel}</Badge>} width={566}>
      {!d ? (
        <p className="text-sm text-muted">Memuat…</p>
      ) : (
        <div className="space-y-5 text-sm">
          <div className="grid grid-cols-4 gap-3">
            <Mini label="Transaksi" value={num(d.transactions)} />
            <Mini label="Halaman" value={num(d.pages)} />
            <Mini label="Total bayar" value={rupiah(d.total)} />
            <Mini label="Kiosk favorit" value={d.favoriteKiosk?.letter ?? '-'} />
          </div>
          <div className="overflow-hidden rounded-2xl border border-line">
            <table className="w-full text-left">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-muted">
                <tr>
                  <th className="px-3 py-2">Tanggal</th>
                  <th className="px-3 py-2">Order</th>
                  <th className="px-3 py-2">Hal</th>
                  <th className="px-3 py-2">Total</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {d.orders.map((o) => (
                  <tr key={o.id}>
                    <td className="px-3 py-2">{shortDate(o.createdAt).replace(/ \d{4}$/, '')}</td>
                    <td className="px-3 py-2">#{o.id}</td>
                    <td className="px-3 py-2">{o.totalPages}</td>
                    <td className="px-3 py-2">{rupiah(o.total)}</td>
                    <td className="px-3 py-2">
                      <StatusBadge status={o.status} label={o.statusLabel} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Field label="Catatan Admin">
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => note !== d.note && patch({ note }, 'Catatan disimpan')}
              rows={3}
              placeholder="..."
              className="w-full rounded-xl border border-line p-3 text-sm outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100"
            />
          </Field>
          <div className="flex gap-3">
            <Link to={`/admin/transaksi?q=${d.phone}`} className="flex-1">
              <Button variant="outline" className="w-full">
                Lihat Semua Transaksi
              </Button>
            </Link>
            <Button
              variant="danger"
              className="flex-1"
              disabled={saving}
              onClick={async () => {
                if (
                  d.blocked ||
                  (await dialog.confirm({
                    title: `Blokir nomor ${formatPhone(d.phone)}?`,
                    message: 'Nomor ini tidak bisa memulai sesi cetak di kiosk mana pun sampai blokirnya dibuka.',
                    confirmLabel: 'Blokir nomor',
                    danger: true,
                  }))
                )
                  void patch({ blocked: !d.blocked }, d.blocked ? 'Blokir dibuka' : 'Nomor diblokir');
              }}
            >
              <Ban className="h-4 w-4" /> {d.blocked ? 'Buka Blokir' : 'Blokir Nomor'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 font-extrabold">{value}</p>
    </div>
  );
}
