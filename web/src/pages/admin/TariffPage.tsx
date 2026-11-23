import { Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, Field, Input, Modal, SectionTitle, Select, Table, Toggle, useDialog, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { rupiah, shortDate } from '../../lib/format';
import type { Kiosk, Promo, Quote, Tariff } from '../../types';

interface TariffResponse {
  current: Tariff;
  scheduled: Tariff | null;
  effective: Tariff;
  promos: Promo[];
  history: { id: number; date: string; change: string; by: string }[];
}

const DAY = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

function promoPeriod(p: Promo) {
  const parts: string[] = [];
  if (p.days.length && p.days.length < 7) {
    const sorted = [...p.days].sort();
    const contiguous = sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1);
    parts.push(contiguous && sorted.length > 2 ? `${DAY[sorted[0]]}–${DAY[sorted[sorted.length - 1]]}` : sorted.map((d) => DAY[d]).join(', '));
  }
  if (p.startTime && p.endTime) parts.push(`${p.startTime}–${p.endTime}`);
  if (p.startDate || p.endDate) parts.push(`${p.startDate ? shortDate(p.startDate) : '…'} – ${p.endDate ? shortDate(p.endDate) : '…'}`);
  return parts.join(' ') || 'Setiap saat';
}

export default function TariffPage() {
  const [data, setData] = useState<TariffResponse | null>(null);
  const [form, setForm] = useState<Tariff | null>(null);
  const [kiosks, setKiosks] = useState<Kiosk[]>([]);
  const [saving, setSaving] = useState(false);
  const [promo, setPromo] = useState<Partial<Promo> | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    const d = await api.get<TariffResponse>('/admin/tariff');
    setData(d);
    setForm(d.scheduled ?? d.current);
  }, []);
  useEffect(() => {
    void load();
    api.get<Kiosk[]>('/admin/kiosks').then(setKiosks).catch(() => {});
  }, [load]);

  if (!form || !data) return <p className="text-sm text-muted">Memuat…</p>;

  const upd = (patch: Partial<Tariff>) => setForm({ ...form, ...patch });
  const save = async () => {
    setSaving(true);
    try {
      const r = await api.put<{ scheduled: boolean }>('/admin/tariff', form);
      toast(r.scheduled ? 'Tarif dijadwalkan' : 'Tarif disimpan & langsung berlaku di kiosk');
      await load();
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Tarif"
        sub="Harga yang tampil dan dihitung di layar kiosk"
        actions={
          <>
            <Button variant="outline" onClick={() => setForm(data.scheduled ?? data.current)}>
              Batal
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? 'Menyimpan…' : 'Simpan Tarif'}
            </Button>
          </>
        }
      />
      {data.scheduled && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Ada tarif terjadwal yang mulai berlaku {new Date(data.scheduled.effectiveFrom!).toLocaleString('id-ID')}. Tarif saat ini: B/W {rupiah(data.current.bw.price)}, Warna {rupiah(data.current.color.price)}.
        </p>
      )}

      <div className="grid grid-cols-[1fr_1fr_1.1fr] gap-5">
        <PriceCard title="Hitam-putih (B/W)" item={form.bw} onChange={(bw) => upd({ bw })} swatch="bg-ink" />
        <PriceCard
          title="Berwarna (CMYK)"
          item={form.color}
          onChange={(color) => upd({ color })}
          swatch="bg-[conic-gradient(var(--color-cyan),var(--color-magenta),var(--color-yellow),var(--color-cyan))]"
        />
        <Simulation tariff={form} />
      </div>

      <Card className="p-6">
        <h2 className="font-bold">Biaya &amp; aturan tambahan</h2>
        <div className="mt-4 grid grid-cols-3 gap-4">
          <Field label="Biaya layanan per transaksi (Rp)">
            <Input type="number" min={0} step={100} value={form.serviceFee} onChange={(e) => upd({ serviceFee: Number(e.target.value) })} />
          </Field>
          <Field label="Minimum transaksi (Rp)">
            <Input type="number" min={0} step={500} value={form.minTransaction} onChange={(e) => upd({ minTransaction: Number(e.target.value) })} />
          </Field>
          <Field label="Pembulatan total">
            <Select value={form.rounding} onChange={(e) => upd({ rounding: Number(e.target.value) as Tariff['rounding'] })}>
              <option value={0}>Tanpa pembulatan</option>
              <option value={100}>Ke Rp 100 terdekat</option>
              <option value={500}>Ke Rp 500 terdekat</option>
              <option value={1000}>Ke Rp 1.000 terdekat</option>
            </Select>
          </Field>
          <Field label="Berlaku untuk kiosk">
            <Select
              value={form.appliesTo === 'all' ? 'all' : String(form.appliesTo[0] ?? 'all')}
              onChange={(e) => upd({ appliesTo: e.target.value === 'all' ? 'all' : [Number(e.target.value)] })}
            >
              <option value="all">Semua Kiosk</option>
              {kiosks.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Mulai berlaku" hint="Kosongkan untuk langsung berlaku saat disimpan">
            <Input
              type="datetime-local"
              value={form.effectiveFrom && new Date(form.effectiveFrom) > new Date() ? toLocalInput(form.effectiveFrom) : ''}
              onChange={(e) => upd({ effectiveFrom: e.target.value ? new Date(e.target.value).toISOString() : null })}
            />
          </Field>
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between p-5">
          <h2 className="font-bold">Tarif promo / jam tertentu</h2>
          <Button
            variant="subtle"
            onClick={() => setPromo({ name: '', appliesTo: 'bw', discountType: 'percent', discountValue: 10, days: [1, 2, 3, 4, 5], startTime: null, endTime: null, startDate: null, endDate: null, enabled: true })}
          >
            <Plus className="h-4 w-4" /> Tambah promo
          </Button>
        </div>
        <Table head={['Nama', 'Jenis', 'Potongan', 'Periode', 'Status', '']} empty={data.promos.length === 0}>
          {data.promos.map((p) => (
            <tr key={p.id}>
              <td className="px-4 py-3 font-semibold">{p.name}</td>
              <td className="px-4 py-3">{p.appliesTo === 'bw' ? 'B/W' : p.appliesTo === 'color' ? 'Warna' : 'Semua'}</td>
              <td className="px-4 py-3">{p.discountType === 'percent' ? `${p.discountValue}%` : `${rupiah(p.discountValue)} / hal`}</td>
              <td className="px-4 py-3">{promoPeriod(p)}</td>
              <td className="px-4 py-3">
                <Badge tone={p.status === 'Aktif' ? 'green' : p.status === 'Terjadwal' ? 'blue' : 'slate'}>{p.status}</Badge>
              </td>
              <td className="px-4 py-3">
                <Button variant="subtle" size="sm" onClick={() => setPromo(p)}>
                  Detail
                </Button>
              </td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card>
        <h2 className="p-5 font-bold">Riwayat perubahan tarif</h2>
        <Table head={['Tanggal', 'Perubahan', 'Oleh']} empty={data.history.length === 0}>
          {data.history.map((h) => (
            <tr key={h.id}>
              <td className="whitespace-nowrap px-4 py-3">{shortDate(h.date)}</td>
              <td className="px-4 py-3">{h.change}</td>
              <td className="px-4 py-3">{h.by}</td>
            </tr>
          ))}
        </Table>
      </Card>

      <PromoModal promo={promo} onClose={() => setPromo(null)} onSaved={load} />
    </div>
  );
}

function PriceCard({ title, item, onChange, swatch }: { title: string; item: Tariff['bw']; onChange: (v: Tariff['bw']) => void; swatch: string }) {
  return (
    <Card className="p-6">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <span className={`h-9 w-9 rounded-xl ${swatch}`} />
          <div>
            <h3 className="font-bold">{title}</h3>
            <p className="text-xs text-muted">{item.description}</p>
          </div>
        </div>
        <Toggle checked={item.active} onChange={(active) => onChange({ ...item, active })} />
      </div>
      <p className="mt-1 text-right text-xs font-semibold text-muted">{item.active ? 'Aktif' : 'Nonaktif'}</p>
      <Field label="Harga per halaman" className="mt-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-muted">Rp</span>
          <Input type="number" min={0} step={100} value={item.price} onChange={(e) => onChange({ ...item, price: Number(e.target.value) })} className="text-lg font-bold" />
          <span className="whitespace-nowrap text-sm text-muted">/ halaman</span>
        </div>
      </Field>
      <Field label="Deskripsi" className="mt-3">
        <Input value={item.description} onChange={(e) => onChange({ ...item, description: e.target.value })} />
      </Field>
    </Card>
  );
}

function Simulation({ tariff }: { tariff: Tariff }) {
  const [pages, setPages] = useState(20);
  const [type, setType] = useState<'bw' | 'color'>('color');
  const [q, setQ] = useState<Quote | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      api
        .post<Quote>('/admin/tariff/simulate', { bwPages: type === 'bw' ? pages : 0, colorPages: type === 'color' ? pages : 0, tariff })
        .then(setQ)
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [pages, type, tariff]);
  const price = type === 'bw' ? tariff.bw.price : tariff.color.price;
  return (
    <Card className="bg-brand-50/50 p-6">
      <h3 className="font-bold">Simulasi harga</h3>
      <p className="text-xs text-muted">Cek hasil hitung sebelum disimpan</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Field label="Jumlah halaman">
          <Input type="number" min={0} value={pages} onChange={(e) => setPages(Math.max(0, Number(e.target.value)))} />
        </Field>
        <Field label="Jenis">
          <Select value={type} onChange={(e) => setType(e.target.value as 'bw' | 'color')}>
            <option value="bw">Hitam-putih</option>
            <option value="color">Berwarna</option>
          </Select>
        </Field>
      </div>
      <div className="mt-4 rounded-xl bg-white p-4">
        <p className="text-xs text-muted">
          {pages} × {rupiah(price)} + layanan
        </p>
        <p className="mt-1 text-[1.625rem] font-extrabold text-brand-700">{rupiah(q?.total ?? 0)}</p>
      </div>
    </Card>
  );
}

function PromoModal({ promo, onClose, onSaved }: { promo: Partial<Promo> | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Partial<Promo>>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const dialog = useDialog();
  useEffect(() => setF(promo ?? {}), [promo]);
  if (!promo) return null;
  const upd = (p: Partial<Promo>) => setF({ ...f, ...p });

  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f, startTime: f.startTime || null, endTime: f.endTime || null, startDate: f.startDate || null, endDate: f.endDate || null };
      if (f.id) await api.put(`/admin/tariff/promos/${f.id}`, body);
      else await api.post('/admin/tariff/promos', body);
      toast('Promo disimpan');
      onSaved();
      onClose();
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!f.id) return;
    const ok = await dialog.confirm({ title: `Hapus promo "${f.name}"?`, message: 'Promo langsung berhenti berlaku untuk tagihan baru.', confirmLabel: 'Hapus promo' });
    if (!ok) return;
    try {
      await api.del(`/admin/tariff/promos/${f.id}`);
      toast('Promo dihapus');
      onSaved();
      onClose();
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={f.id ? 'Ubah promo' : 'Tambah promo'}
      sub="Potongan otomatis untuk tagihan di hari, jam, dan tanggal yang dipilih."
      footer={
        <>
          {f.id && (
            <Button variant="danger" className="mr-auto" onClick={remove}>
              <Trash2 className="h-4 w-4" /> Hapus
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            Batal
          </Button>
          <Button onClick={save} disabled={busy || !f.name}>
            {f.id ? 'Simpan perubahan' : 'Tambah promo'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-4">
        <Field label="Nama" className="col-span-2">
          <Input value={f.name ?? ''} onChange={(e) => upd({ name: e.target.value })} placeholder="Happy hour pagi" />
        </Field>
        <Field label="Berlaku untuk">
          <Select value={f.appliesTo} onChange={(e) => upd({ appliesTo: e.target.value as Promo['appliesTo'] })}>
            <option value="bw">B/W</option>
            <option value="color">Warna</option>
            <option value="all">Semua</option>
          </Select>
        </Field>
        <Field label="Potongan">
          <div className="flex gap-2">
            <Select value={f.discountType} onChange={(e) => upd({ discountType: e.target.value as Promo['discountType'] })} className="w-[7.5rem]">
              <option value="percent">%</option>
              <option value="per_page">Rp / hal</option>
            </Select>
            <Input type="number" min={1} value={f.discountValue ?? 0} onChange={(e) => upd({ discountValue: Number(e.target.value) })} />
          </div>
        </Field>
        <Field label="Hari" className="col-span-2">
          <div className="flex gap-1.5">
            {DAY.map((d, i) => {
              const on = f.days?.includes(i);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => upd({ days: on ? f.days!.filter((x) => x !== i) : [...(f.days ?? []), i] })}
                  className={`h-9 flex-1 rounded-lg text-xs font-semibold ${on ? 'bg-brand-600 text-white' : 'bg-slate-100 text-muted'}`}
                >
                  {d}
                </button>
              );
            })}
          </div>
        </Field>
        <Field label="Jam mulai">
          <Input type="time" value={f.startTime ?? ''} onChange={(e) => upd({ startTime: e.target.value })} />
        </Field>
        <Field label="Jam selesai">
          <Input type="time" value={f.endTime ?? ''} onChange={(e) => upd({ endTime: e.target.value })} />
        </Field>
        <Field label="Tanggal mulai">
          <Input type="date" value={f.startDate ?? ''} onChange={(e) => upd({ startDate: e.target.value })} />
        </Field>
        <Field label="Tanggal selesai">
          <Input type="date" value={f.endDate ?? ''} onChange={(e) => upd({ endDate: e.target.value })} />
        </Field>
        <div className="col-span-2">
          <Toggle checked={!!f.enabled} onChange={(enabled) => upd({ enabled })} label="Promo aktif" />
        </div>
      </div>
    </Modal>
  );
}
