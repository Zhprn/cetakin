import { Copy, ExternalLink, KeyRound, Plus } from 'lucide-react';
import { PASSWORD_HINT, passwordValid } from './ChangePassword';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Card, Field, Input, Meter, Modal, SectionTitle, Select, Table, Toggle, useDialog, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { relativeDay, time } from '../../lib/format';
import type { AdminUser, Kiosk } from '../../types';
import { PrinterStatus } from './DashboardPage';

interface UserForm {
  id?: number;
  name: string;
  email: string;
  phone: string;
  role: AdminUser['role'];
  kioskScope: string;
  password: string;
  mustChangePassword: boolean;
  active: boolean;
}
const EMPTY: UserForm = { name: '', email: '', phone: '', role: 'operator', kioskScope: 'all', password: '', mustChangePassword: true, active: true };

export default function SettingsPage() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [kiosks, setKiosks] = useState<Kiosk[]>([]);
  /** null = modal user tertutup */
  const [form, setForm] = useState<UserForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [kioskEdit, setKioskEdit] = useState<Partial<Kiosk> | null>(null);
  const [pairing, setPairing] = useState<{ code: string; key: string } | null>(null);
  const [auditLog, setAuditLog] = useState<{ id: number; email: string | null; action: string; target: string | null; ip: string | null; createdAt: string }[]>([]);
  const toast = useToast();
  const dialog = useDialog();

  const load = useCallback(() => {
    api.get<AdminUser[]>('/admin/users').then(setUsers).catch(() => {});
    api.get<Kiosk[]>('/admin/kiosks').then(setKiosks).catch(() => {});
    api.get<typeof auditLog>('/admin/audit', { limit: 15 }).then(setAuditLog).catch(() => {});
  }, []);
  useEffect(load, [load]);

  const pairKiosk = async (k: Kiosk) => {
    if (
      k.paired &&
      !(await dialog.confirm({
        title: `Ganti kunci ${k.name}?`,
        message: 'Layar kiosk yang sedang terpasang akan langsung terputus dan harus dipasangkan ulang dengan link baru.',
        confirmLabel: 'Ganti kunci',
      }))
    )
      return;
    try {
      setPairing(await api.post<{ code: string; key: string }>(`/admin/kiosks/${k.id}/device-key`));
      load();
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };

  const formValid = !!form && !!form.name && !!form.email && (form.id ? !form.password || passwordValid(form.password) : passwordValid(form.password));
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!form || !formValid) return;
    setBusy(true);
    try {
      const body = { ...form, password: form.password || undefined };
      if (form.id) await api.put(`/admin/users/${form.id}`, body);
      else await api.post('/admin/users', body);
      toast(form.id ? 'User diperbarui' : 'User ditambahkan');
      setForm(null);
      load();
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const maintenance = async (k: Kiosk, body: Record<string, unknown>, msg: string) => {
    try {
      const updated = await api.post<Kiosk>(`/admin/kiosks/${k.id}/maintenance`, body);
      setKiosks((ks) => ks.map((x) => (x.id === k.id ? updated : x)));
      toast(msg);
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };

  const scopeLabel = (s: string) => (s === 'all' ? 'Semua kiosk' : (kiosks.find((k) => String(k.id) === s)?.name ?? s));

  return (
    <div className="space-y-6">
      <SectionTitle title="Pengaturan" sub="Kelola user yang bisa masuk ke Cetakin Admin" />

      <Card>
        <div className="flex items-center justify-between p-5">
          <h2 className="font-bold">User admin</h2>
          <Button variant="subtle" onClick={() => setForm(EMPTY)}>
            <Plus className="h-4 w-4" /> Tambah user
          </Button>
        </div>
        <Table head={['Nama', 'Email', 'Role', 'Kiosk', 'Login terakhir', 'Status', '']}>
          {users.map((u) => (
            <tr key={u.id}>
              <td className="px-4 py-3 font-semibold">
                {u.name} {u.id === me?.id && <span className="text-xs text-muted">(Anda)</span>}
              </td>
              <td className="px-4 py-3">{u.email}</td>
              <td className="px-4 py-3">{u.role === 'super_admin' ? 'Super admin' : 'Operator'}</td>
              <td className="px-4 py-3">{scopeLabel(u.kioskScope)}</td>
              <td className="whitespace-nowrap px-4 py-3">{u.lastLogin ? `${relativeDay(u.lastLogin)} ${time(u.lastLogin)}` : '-'}</td>
              <td className="px-4 py-3">
                <Badge tone={u.active ? 'green' : 'slate'}>{u.active ? 'Aktif' : 'Nonaktif'}</Badge>
              </td>
              <td className="px-4 py-3">
                <Button
                  variant="subtle"
                  size="sm"
                  onClick={() => setForm({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, kioskScope: u.kioskScope, password: '', mustChangePassword: u.mustChangePassword, active: u.active })}
                >
                  Ubah
                </Button>
              </td>
            </tr>
          ))}
        </Table>
        <p className="px-5 py-4 text-xs text-muted">
          Super admin: semua menu termasuk tarif &amp; pengaturan. Operator: lihat dashboard, transaksi &amp; pelanggan, cetak ulang.
        </p>
      </Card>

      {form && (
        <Modal
          open
          onClose={() => setForm(null)}
          title={form.id ? `Ubah user ${form.name}` : 'Tambah user admin'}
          sub={form.id ? 'Kosongkan password bila tidak ingin mereset.' : 'User baru login dengan password sementara di bawah.'}
          footer={
            <>
              <Button type="button" variant="outline" onClick={() => setForm(null)}>
                Batal
              </Button>
              <Button type="submit" form="user-form" disabled={busy || !formValid}>
                {form.id ? 'Simpan perubahan' : 'Tambah user'}
              </Button>
            </>
          }
        >
          <form id="user-form" onSubmit={save} className="grid grid-cols-2 gap-4">
            <Field label="Nama" className="col-span-2">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Siti Rahma" />
            </Field>
            <Field label="Email">
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="siti@cetakin.id" />
            </Field>
            <Field label="No HP">
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="0813 xxxx 2290" />
            </Field>
            <Field label="Role">
              <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as AdminUser['role'] })}>
                <option value="operator">Operator</option>
                <option value="super_admin">Super admin</option>
              </Select>
            </Field>
            <Field label="Kiosk">
              <Select value={form.kioskScope} onChange={(e) => setForm({ ...form, kioskScope: e.target.value })}>
                <option value="all">Semua kiosk</option>
                {kiosks.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={form.id ? 'Reset password (opsional)' : 'Password sementara'} hint={PASSWORD_HINT} className="col-span-2">
              <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="••••••••" autoComplete="new-password" />
            </Field>
            <div className="col-span-2 flex flex-col items-start gap-3">
              <Toggle checked={form.mustChangePassword} onChange={(v) => setForm({ ...form, mustChangePassword: v })} label="User wajib ganti password saat login pertama" />
              <Toggle checked={form.active} onChange={(v) => setForm({ ...form, active: v })} label="Akun aktif" />
            </div>
          </form>
        </Modal>
      )}

      <Card className="p-6">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Kiosk &amp; printer</h2>
          <Button variant="subtle" size="sm" onClick={() => setKioskEdit({ code: '', letter: '', name: '', location: '', theme: 'light', active: true })}>
            <Plus className="h-4 w-4" /> Kiosk
          </Button>
        </div>
        <ul className="mt-4 grid gap-3 xl:grid-cols-2">
          {kiosks.map((k) => (
            <li key={k.id} className="rounded-xl border border-line p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-bold">{k.name}</p>
                  <p className="text-xs text-muted">
                    {k.code} · {k.paired ? 'perangkat terpasang' : <span className="font-semibold text-amber-600">belum dipasangkan</span>}
                  </p>
                </div>
                <PrinterStatus k={k} />
              </div>
              <div className="mt-3 grid grid-cols-3 gap-3 text-xs text-muted">
                <Supply label={`Kertas ${k.paperSheets}/${k.paperCapacity}`} value={k.paperPct} />
                <Supply label={`Tinta hitam ${k.inkBlackPct}%`} value={k.inkBlackPct} />
                <Supply label={`Tinta warna ${k.inkColorPct}%`} value={k.inkColorPct} />
              </div>
              {k.printerMessage && <p className="mt-2 text-xs text-red-600">{k.printerMessage}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const valid = (v: string) => /^\d+$/.test(v) && +v >= 1 && +v <= 10000;
                    const raw = await dialog.prompt({
                      title: `Tambah kertas · ${k.name}`,
                      message: `Sisa sekarang ${k.paperSheets} lembar. Hitung lembar yang dimasukkan ke tray printer.`,
                      confirmLabel: 'Tambah kertas',
                      input: {
                        label: 'Jumlah lembar ditambahkan',
                        type: 'number',
                        placeholder: 'mis. 300',
                        validate: (v) => (valid(v) ? null : 'Isi angka 1–10000'),
                        hint: (v) => (valid(v) ? `Setelah ditambah: ${k.paperSheets + +v}/${k.paperSheets + +v} lembar` : 'Kapasitas akan disamakan dengan total kertas setelah ditambah'),
                      },
                    });
                    if (raw) void maintenance(k, { addPaper: +raw }, `Kertas +${raw} lembar (total ${k.paperSheets + +raw})`);
                  }}
                >
                  Tambah kertas
                </Button>
                <Button size="sm" variant="outline" onClick={() => maintenance(k, { refillBlack: true, refillColor: true }, 'Tinta diisi penuh')}>
                  Isi tinta
                </Button>
                {k.printerStatus !== 'online' ? (
                  <Button size="sm" onClick={() => maintenance(k, { status: 'online' }, 'Printer online, antrean dilanjutkan')}>
                    Recovery / Online
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => maintenance(k, { status: 'paused' }, 'Printer dijeda')}>
                    Jeda
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => setKioskEdit(k)}>
                  Ubah
                </Button>
                <Button size="sm" variant={k.paired ? 'ghost' : 'primary'} onClick={() => pairKiosk(k)}>
                  <KeyRound className="h-3.5 w-3.5" /> {k.paired ? 'Ganti kunci' : 'Pasangkan'}
                </Button>
                <a href="/" target="_blank" rel="noreferrer">
                  <Button size="sm" variant="ghost">
                    Buka layar <ExternalLink className="h-3.5 w-3.5" />
                  </Button>
                </a>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <h2 className="p-5 font-bold">Log aktivitas admin</h2>
        <Table head={['Waktu', 'Admin', 'Aksi', 'Target', 'IP']} empty={auditLog.length === 0}>
          {auditLog.map((a) => (
            <tr key={a.id}>
              <td className="px-4 py-3">{`${relativeDay(a.createdAt)} ${time(a.createdAt)}`}</td>
              <td className="px-4 py-3">{a.email ?? '-'}</td>
              <td className="px-4 py-3 font-mono text-xs">{a.action}</td>
              <td className="px-4 py-3">{a.target ?? '-'}</td>
              <td className="px-4 py-3 text-muted">{a.ip ?? '-'}</td>
            </tr>
          ))}
        </Table>
      </Card>

      <KioskModal kiosk={kioskEdit} onClose={() => setKioskEdit(null)} onSaved={load} />
      <Modal
        open={!!pairing}
        onClose={() => setPairing(null)}
        title={`Kunci perangkat ${pairing?.code ?? ''}`}
        sub="Kunci hanya ditampilkan sekali. Simpan atau langsung buka link di layar kiosk."
        footer={<Button onClick={() => setPairing(null)}>Selesai</Button>}
      >
        {pairing && <PairingInfo code={pairing.code} secret={pairing.key} />}
      </Modal>
    </div>
  );
}

function PairingInfo({ code, secret }: { code: string; secret: string }) {
  const link = `${window.location.origin}/kiosk/${code}#key=${secret}`;
  const toast = useToast();
  const copy = (v: string) => navigator.clipboard?.writeText(v).then(() => toast('Disalin'));
  return (
    <div className="space-y-4 text-sm">
      <Field label="Link pemasangan (buka di browser layar kiosk)">
        <div className="flex gap-2">
          <Input readOnly value={link} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
          <Button variant="outline" onClick={() => copy(link)}>
            <Copy className="h-4 w-4" />
          </Button>
        </div>
      </Field>
      <Field label="Kunci perangkat (bila ingin ditempel manual)">
        <div className="flex gap-2">
          <Input readOnly value={secret} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
          <Button variant="outline" onClick={() => copy(secret)}>
            <Copy className="h-4 w-4" />
          </Button>
        </div>
      </Field>
      <p className="rounded-xl bg-amber-50 px-3 py-2 text-amber-800">Jangan bagikan kunci ini. Siapa pun yang memegangnya bisa mengoperasikan layar kiosk tersebut.</p>
    </div>
  );
}

function Supply({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="mb-1">{label}</p>
      <Meter value={value} />
    </div>
  );
}

function KioskModal({ kiosk, onClose, onSaved }: { kiosk: Partial<Kiosk> | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Partial<Kiosk>>({});
  const toast = useToast();
  useEffect(() => setF(kiosk ?? {}), [kiosk]);
  if (!kiosk) return null;
  const valid = !!f.code && !!f.letter && !!f.name;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    try {
      const body = { code: f.code, letter: f.letter, name: f.name, location: f.location ?? '', theme: 'light', active: f.active ?? true };
      if (f.id) await api.put(`/admin/kiosks/${f.id}`, body);
      else await api.post('/admin/kiosks', body);
      toast('Kiosk disimpan');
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
      title={f.id ? `Ubah ${f.name}` : 'Tambah kiosk'}
      sub={f.id ? `${f.code} · kertas ${f.paperSheets}/${f.paperCapacity} lembar` : 'Kiosk baru mulai dengan kertas 0 lembar. Isi lewat tombol Tambah kertas.'}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" form="kiosk-form" disabled={!valid}>
            {f.id ? 'Simpan perubahan' : 'Tambah kiosk'}
          </Button>
        </>
      }
    >
      <form id="kiosk-form" onSubmit={save} className="grid grid-cols-2 gap-4">
        <Field label="Kode kiosk" hint="Dipakai di URL layar kiosk, mis. CTK-A01">
          <Input value={f.code ?? ''} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} />
        </Field>
        <Field label="Huruf">
          <Input value={f.letter ?? ''} maxLength={2} onChange={(e) => setF({ ...f, letter: e.target.value.toUpperCase() })} />
        </Field>
        <Field label="Nama" className="col-span-2">
          <Input value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Kiosk D · Lt. 3" />
        </Field>
        <Field label="Lokasi / printer" hint='Untuk PRINTER_MODE=cups isi "cups:NamaPrinter"' className="col-span-2">
          <Input value={f.location ?? ''} onChange={(e) => setF({ ...f, location: e.target.value })} />
        </Field>
        <div className="col-span-2">
          <Toggle checked={f.active ?? true} onChange={(active) => setF({ ...f, active })} label="Kiosk aktif" />
        </div>
      </form>
    </Modal>
  );
}
