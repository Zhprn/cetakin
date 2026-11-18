import { AlertCircle, ArrowRight, CheckCircle2, FileText, Link2, Plus, Timer, UploadCloud, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Logo } from '../../components/Logo';
import { api, ApiError, uploadWithProgress } from '../../lib/api';
import { fileSize, rupiah, useCountdown } from '../../lib/format';
import { useSocketEvent, useSocketJoin } from '../../lib/socket';
import type { DocumentInfo, Order, PrintProgress, Session } from '../../types';
import { MButton, MobileShell } from './MobileShell';

interface Pending {
  key: string;
  name: string;
  size: number;
  progress: number;
  error?: string;
  processing?: boolean;
}

const ACCEPT = '.pdf,.docx,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MAX = 20 * 1024 * 1024;

/** Halaman HP setelah scan QR kiosk: Scan QR → Dokumen Terkirim → Pembayaran diterima. */
export default function UploadPage() {
  const { token: param = '' } = useParams();
  const [session, setSession] = useState<Session | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [view, setView] = useState<'upload' | 'sent'>('upload');
  const input = useRef<HTMLInputElement>(null);
  const token = session?.token ?? null;

  const load = () =>
    api
      .get<Session>(`/upload/${param}`)
      .then((s) => {
        setSession(s);
        if (s.documents.some((d) => d.submitted) && s.documents.every((d) => d.submitted)) setView('sent');
      })
      .catch((e: ApiError) => setFatal(e.message));

  useEffect(() => {
    load();
  }, [param]); // eslint-disable-line react-hooks/exhaustive-deps

  useSocketJoin('session:join', token);
  useSocketEvent<Session>('session:updated', (s) => setSession(s));
  useSocketEvent<Session>('session:submitted', (s) => setSession(s));
  useSocketEvent<Order>('order:updated', (o) => setSession((s) => (s ? { ...s, order: o } : s)));
  useSocketEvent<PrintProgress>('print:progress', (p) =>
    setSession((s) => (s?.order && s.order.id === p.orderId ? { ...s, order: { ...s.order, pagesPrinted: p.printed } } : s)),
  );
  useSocketEvent('session:cancelled', () => setFatal('Sesi dibatalkan di kiosk. Scan ulang QR untuk memulai lagi.'));
  useSocketEvent('session:expired', () => setFatal('Sesi berakhir. Scan ulang QR di layar kiosk.'));

  const { seconds, label } = useCountdown(session?.expiresAt);

  const pick = async (files: FileList | null) => {
    if (!files || !token) return;
    for (const file of Array.from(files)) {
      const key = `${file.name}-${file.size}-${Date.now()}`;
      if (file.size > MAX) {
        setPending((p) => [...p, { key, name: file.name, size: file.size, progress: 0, error: 'Ukuran file melebihi 20 MB' }]);
        continue;
      }
      setPending((p) => [...p, { key, name: file.name, size: file.size, progress: 0 }]);
      try {
        await uploadWithProgress<DocumentInfo>(`/upload/${token}/files`, file, (progress) =>
          setPending((p) => p.map((x) => (x.key === key ? { ...x, progress, processing: progress >= 100 } : x))),
        );
        setPending((p) => p.filter((x) => x.key !== key));
      } catch (e) {
        setPending((p) => p.map((x) => (x.key === key ? { ...x, error: (e as Error).message, processing: false } : x)));
      }
    }
    if (input.current) input.current.value = '';
  };

  const remove = async (docId: string) => {
    if (!token) return;
    setSession(await api.del<Session>(`/upload/${token}/files/${docId}`));
  };

  const submit = async () => {
    if (!token) return;
    setSubmitting(true);
    try {
      setSession(await api.post<Session>(`/upload/${token}/submit`));
      setView('sent');
    } catch (e) {
      setFatal((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  if (fatal) {
    return (
      <MobileShell>
        <Logo className="text-[30px]" />
        <div className="mt-16 flex flex-col items-center text-center">
          <AlertCircle className="h-14 w-14 text-amber-500" />
          <h1 className="mt-4 text-xl font-bold">Tidak dapat melanjutkan</h1>
          <p className="mt-2 text-sm text-muted">{fatal}</p>
        </div>
      </MobileShell>
    );
  }
  if (!session) {
    return (
      <MobileShell>
        <Logo className="text-[30px]" />
        <p className="mt-16 text-center text-sm text-muted">Menghubungkan ke kiosk…</p>
      </MobileShell>
    );
  }

  const order = session.order;
  if (order && ['paid', 'printing', 'printed', 'print_failed', 'print_paused'].includes(order.status)) {
    return <PaidView order={order} />;
  }

  const docs = session.documents;

  if (view === 'sent') {
    return (
      <MobileShell
        footer={
          !order && (
            <MButton variant="outline" onClick={() => setView('upload')}>
              <Plus className="h-5 w-5" /> Tambah Dokumen
            </MButton>
          )
        }
      >
        <Logo className="text-[30px]" />
        <div className="mt-8 flex flex-col items-center text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50">
            <CheckCircle2 className="h-9 w-9 text-emerald-600" />
          </div>
          <h1 className="mt-4 text-[22px] font-extrabold">Dokumen Terkirim</h1>
          <p className="mt-1.5 text-sm text-muted">Lanjutkan di layar kiosk: pilih hitam-putih atau berwarna, lalu bayar.</p>
        </div>
        <ul className="mt-6 space-y-2.5">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-3 rounded-xl border border-line p-3">
              <FileIcon name={d.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{d.name}</p>
                <p className="text-xs text-muted">
                  {d.pages} hal · {fileSize(d.size)}
                </p>
              </div>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">Terkirim</span>
            </li>
          ))}
        </ul>
        {order?.status === 'pending_payment' && (
          <div className="mt-6 rounded-xl bg-brand-50 p-4 text-sm">
            <p className="font-semibold text-brand-800">Tagihan #{order.id}: {rupiah(order.total)}</p>
            <p className="mt-1 text-brand-700">Scan QRIS di layar kiosk untuk membayar.</p>
          </div>
        )}
      </MobileShell>
    );
  }

  const uploading = pending.some((p) => !p.error);

  return (
    <MobileShell
      footer={
        <MButton disabled={!docs.length || uploading || submitting || seconds <= 0} onClick={submit}>
          {submitting ? 'Mengirim…' : 'Kirim ke Kiosk'} <ArrowRight className="h-5 w-5" />
        </MButton>
      }
    >
      <Logo className="text-[30px]" />
      <div className="mt-[12px] space-y-5">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
            <Link2 className="h-3.5 w-3.5" /> Terhubung ke Kiosk {session.kiosk.code}
          </span>
          <h1 className="mt-4 text-[24px] font-extrabold tracking-tight">Upload dokumen</h1>
          <p className="mt-1 text-sm text-muted">Sesi untuk {session.phoneMasked}. Halaman dihitung dan dicetak di layar kiosk.</p>
        </div>

        <button
          onClick={() => input.current?.click()}
          className="flex h-[214px] w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-brand-200 bg-brand-50/40 active:bg-brand-50"
        >
          <span className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-brand-100">
            <UploadCloud className="h-7 w-7 text-brand-600" />
          </span>
          <span className="mt-3 text-xs text-muted">PDF, DOCX, JPG, PNG. maks 20mb</span>
          <span className="mt-4 rounded-xl bg-brand-600 px-6 py-2.5 text-sm font-bold text-white">Ketuk untuk pilih file</span>
        </button>
        <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(e) => pick(e.target.files)} />

        {(docs.length > 0 || pending.length > 0) && (
          <ul className="space-y-2.5">
            {docs.map((d) => (
              <li key={d.id} className="rounded-xl border border-line p-[13px]">
                <div className="flex items-center gap-3">
                  <FileIcon name={d.name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{d.name}</p>
                    <p className="text-xs text-muted">
                      {fileSize(d.size)} · {d.pages} halaman
                    </p>
                  </div>
                  <button onClick={() => remove(d.id)} className="rounded-lg p-1.5 text-muted active:bg-slate-100" aria-label="Hapus">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-2.5 h-2 rounded-full bg-emerald-500" />
              </li>
            ))}
            {pending.map((p) => (
              <li key={p.key} className={`rounded-xl border p-[13px] ${p.error ? 'border-red-200 bg-red-50' : 'border-line'}`}>
                <div className="flex items-center gap-3">
                  <FileIcon name={p.name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{p.name}</p>
                    <p className={`text-xs ${p.error ? 'text-red-600' : 'text-muted'}`}>
                      {p.error ?? (p.processing ? 'Memeriksa & menghitung halaman…' : fileSize(p.size))}
                    </p>
                  </div>
                  {p.error && (
                    <button onClick={() => setPending((x) => x.filter((y) => y.key !== p.key))} className="p-1.5 text-red-500" aria-label="Tutup">
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                {!p.error && (
                  <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-slate-200">
                    <div className="h-full rounded-full bg-brand-500 transition-[width]" style={{ width: `${p.progress}%` }} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className={`flex items-center gap-2.5 rounded-xl px-[13px] py-[15px] text-sm font-semibold ${seconds < 60 ? 'bg-red-50 text-red-600' : 'bg-slate-50 text-ink'}`}>
          <Timer className="h-6 w-6" />
          {seconds > 0 ? `Sesi berakhir dalam ${label}` : 'Sesi upload berakhir. Perbarui QR di kiosk.'}
        </div>
      </div>
    </MobileShell>
  );
}

function FileIcon({ name }: { name: string }) {
  const ext = name.split('.').pop()?.toUpperCase() ?? '';
  const color = ext === 'PDF' ? 'bg-red-50 text-red-600' : ext === 'DOCX' ? 'bg-blue-50 text-blue-600' : 'bg-amber-50 text-amber-600';
  return (
    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${color}`}>
      <FileText className="h-5 w-5" />
    </span>
  );
}

/** Scan QRIS — tampilan HP setelah pembayaran diterima. */
export function PaidView({ order }: { order: Order }) {
  const failed = order.status === 'print_failed' || order.status === 'print_paused';
  return (
    <MobileShell>
      <Logo className="text-[30px]" />
      <div className="mt-8 flex flex-col items-center text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50">
          <CheckCircle2 className="h-9 w-9 text-emerald-600" />
        </div>
        <h1 className="mt-4 text-[22px] font-extrabold">Pembayaran diterima</h1>
        <p className="mt-1.5 text-sm text-muted">
          {order.status === 'printed'
            ? `Order #${order.id} selesai dicetak. Ambil di slot output kiosk.`
            : failed
              ? `Order #${order.id} tertunda: ${order.failureReason ?? 'printer bermasalah'}. Petugas akan membantu.`
              : `Order #${order.id} sedang dicetak. Ambil di slot output kiosk.`}
        </p>
      </div>
      <div className="mt-6 rounded-2xl border border-line p-5">
        <p className="text-sm text-muted">
          {order.totalPages} halaman · {order.printType === 'Campuran' ? 'campuran' : order.printType === 'Warna' ? 'berwarna' : 'hitam-putih'}
        </p>
        <p className="mt-1 text-[30px] font-extrabold">{rupiah(order.total)}</p>
        <div className="mt-4 flex justify-between border-t border-dashed border-line pt-4 text-sm">
          <span className="text-muted">Dibayar via</span>
          <span className="font-bold">
            {order.paymentMethod ?? 'QRIS'}
            {order.paymentChannel ? ` · ${order.paymentChannel}` : ''}
          </span>
        </div>
        {order.status !== 'printed' && (
          <div className="mt-4">
            <div className="flex justify-between text-xs text-muted">
              <span>Progres cetak</span>
              <span>
                {order.pagesPrinted}/{order.totalPages}
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full bg-brand-500" style={{ width: `${(order.pagesPrinted / Math.max(1, order.totalPages)) * 100}%` }} />
            </div>
          </div>
        )}
      </div>
      <p className="mt-8 text-center text-xs text-muted">Struk dikirim ke WhatsApp {order.phoneMasked}</p>
      <p className="mt-auto pt-24 text-center text-xs text-slate-400">PT Cetakin Gralana Prima • Layanan Cetak Mandiri</p>
    </MobileShell>
  );
}
