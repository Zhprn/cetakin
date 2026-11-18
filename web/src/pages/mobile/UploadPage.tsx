import { AlertCircle, ArrowRight, Plus, Printer, Timer, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Logo, SuccessBadge } from '../../components/Logo';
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
const card = 'rounded-2xl border border-[#c9ccd6] bg-white shadow-[0_16px_32px_-24px_rgba(19,20,28,.4)]';
const dotColor = (i: number) => (i % 2 === 0 ? 'bg-magenta' : 'bg-sky-400');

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
        <Logo className="h-[47px]" />
        <div className="mt-16 flex flex-col items-center text-center">
          <AlertCircle className="h-14 w-14 text-sun-600" />
          <h1 className="mt-4 text-xl font-bold">Tidak dapat melanjutkan</h1>
          <p className="mt-2 text-sm text-muted">{fatal}</p>
        </div>
      </MobileShell>
    );
  }
  if (!session) {
    return (
      <MobileShell>
        <Logo className="h-[47px]" />
        <p className="mt-16 text-center text-sm text-muted">Menghubungkan ke kiosk…</p>
      </MobileShell>
    );
  }

  const order = session.order;
  if (order && ['paid', 'printing', 'printed', 'print_failed', 'print_paused'].includes(order.status)) {
    return <PaidView order={order} />;
  }

  const docs = session.documents;

  // ---------------------------------------------------------------- Dokumen Terkirim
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
        <div className="mt-6 flex flex-col items-center text-center">
          <SuccessBadge size={72} />
          <h1 className="mt-3 text-[24px] font-bold">Dokumen Terkirim</h1>
          <p className="mt-2 text-[12px] text-[#3c3e48]">Lanjutkan di layar kiosk: pilih hitam-putih atau berwarna, lalu bayar.</p>
        </div>
        <ul className={`mt-6 divide-y divide-line px-3 ${card}`}>
          {docs.map((d, i) => (
            <li key={d.id} className="flex items-center gap-2 py-3.5 text-[13px]">
              <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor(i)}`} />
              <span className="min-w-0 flex-1 truncate font-semibold">{d.name}</span>
              <span className="text-[#9b9da7]">Terkirim</span>
            </li>
          ))}
        </ul>
        {order?.status === 'pending_payment' && (
          <div className="mt-5 rounded-2xl border border-brand-200 bg-brand-50 p-4 text-[13px]">
            <p className="font-semibold text-brand-800">
              Tagihan #{order.id}: {rupiah(order.total)}
            </p>
            <p className="mt-1 text-brand-700">Scan QRIS di layar kiosk untuk membayar.</p>
          </div>
        )}
      </MobileShell>
    );
  }

  // ---------------------------------------------------------------- Scan QR / Upload dokumen
  const uploading = pending.some((p) => !p.error);

  return (
    <MobileShell
      footer={
        <MButton disabled={!docs.length || uploading || submitting || seconds <= 0} onClick={submit}>
          {submitting ? 'Mengirim…' : 'Kirim ke Kiosk'} <ArrowRight className="h-5 w-5" />
        </MButton>
      }
    >
      <Logo className="h-[47px]" />
      <div className="mt-3 space-y-5">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full bg-[#dfe7ef] px-4 py-2 text-[12px]">
            <span className="h-2 w-2 rounded-full bg-sky-400" /> Terhubung ke Kiosk {session.kiosk.code}
          </span>
          <h1 className="mt-4 text-[24px] font-bold tracking-tight">Upload dokumen</h1>
          <p className="mt-2 text-[12px] text-[#3c3e48]">
            Sesi untuk <b className="text-ink">{session.phoneMasked}.</b> Halaman dihitung dan dicetak di layar kiosk.
          </p>
        </div>

        <button
          onClick={() => input.current?.click()}
          className="flex h-[214px] w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-sky-400 active:bg-sky-50"
        >
          <span className="flex h-[52px] w-[52px] items-center justify-center rounded-xl bg-[#dcebf7]">
            <Upload className="h-5 w-5 text-sky-600" />
          </span>
          <span className="mt-4 text-[11px] text-[#3c3e48]">PDF, DOCX, JPG, PNG. maks 20mb</span>
          <span className="mt-2 text-[13px] font-semibold">Ketuk untuk pilih file</span>
        </button>
        <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(e) => pick(e.target.files)} />

        {(docs.length > 0 || pending.length > 0) && (
          <ul className="space-y-2.5">
            {docs.map((d, i) => (
              <li key={d.id} className={`p-[13px] ${card}`}>
                <div className="flex items-center gap-2 text-[13px]">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor(i)}`} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{d.name}</span>
                  <span className="text-[#7c7f8a]">
                    {fileSize(d.size)} · {d.pages} hal
                  </span>
                  <button onClick={() => remove(d.id)} className="-mr-1 rounded-lg p-1 text-muted active:bg-slate-100" aria-label="Hapus">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="bg-cmy mt-2.5 h-2 rounded-full" />
              </li>
            ))}
            {pending.map((p) => (
              <li key={p.key} className={`rounded-2xl border p-[13px] ${p.error ? 'border-red-200 bg-red-50' : 'border-[#c9ccd6] bg-white'}`}>
                <div className="flex items-center gap-2 text-[13px]">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-magenta" />
                  <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
                  {!p.error && <span className="text-[#7c7f8a]">{p.processing ? 'Memeriksa…' : fileSize(p.size)}</span>}
                  {p.error && (
                    <button onClick={() => setPending((x) => x.filter((y) => y.key !== p.key))} className="p-1 text-red-500" aria-label="Tutup">
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                {p.error ? (
                  <p className="mt-1.5 text-[12px] text-red-600">{p.error}</p>
                ) : (
                  <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-[#ececec]">
                    <div className="bg-cmy h-full rounded-full transition-[width]" style={{ width: `${p.progress}%` }} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <div
          className={`flex items-center gap-2.5 rounded-2xl border px-[13px] py-[15px] text-[14px] ${
            seconds < 60 ? 'border-red-300 bg-red-50 text-red-600' : 'border-sun-400 bg-sun-50 text-sun-600'
          }`}
        >
          <Timer className="h-6 w-6" />
          {seconds > 0 ? `Sesi berakhir dalam ${label}` : 'Sesi upload berakhir. Perbarui QR di kiosk.'}
        </div>
      </div>
    </MobileShell>
  );
}

/** Scan QRIS — tampilan HP setelah pembayaran diterima. */
export function PaidView({ order }: { order: Order }) {
  const failed = order.status === 'print_failed' || order.status === 'print_paused';
  const kind = order.printType === 'Campuran' ? 'campuran' : order.printType === 'Warna' ? 'berwarna' : 'hitam-putih';
  return (
    <MobileShell footer={<p className="text-center text-[12px] text-[#3c3e48]">PT Cetakin Gralana Prima • Layanan Cetak Mandiri</p>}>
      <div className="mt-6 flex flex-col items-center text-center">
        <div className="flex h-[72px] w-[72px] items-center justify-center rounded-full border-2 border-sky-400">
          <Printer className="h-8 w-8 text-ink" />
        </div>
        <h1 className="mt-4 text-[24px] font-bold">Pembayaran diterima</h1>
        <p className="mt-2 text-[12px] text-[#3c3e48]">
          Order <b className="text-ink">#{order.id}</b>{' '}
          {order.status === 'printed'
            ? 'selesai dicetak. Ambil di slot output kiosk.'
            : failed
              ? `tertunda: ${order.failureReason ?? 'printer bermasalah'}. Petugas akan membantu.`
              : 'sedang dicetak. Ambil di slot output kiosk.'}
        </p>
      </div>
      <div className={`mt-6 px-3 ${card}`}>
        <div className="flex items-center justify-between border-b border-line py-4 text-[12px]">
          <span className="text-[#3c3e48]">
            {order.totalPages} halaman · {kind}
          </span>
          <span className="text-[13px] font-semibold">{rupiah(order.total)}</span>
        </div>
        <div className="flex items-center justify-between py-3 text-[12px]">
          <span className="text-[#3c3e48]">Dibayar via</span>
          <span className="rounded-lg bg-brand-100 px-2.5 py-1.5 font-semibold text-magenta">
            {order.paymentMethod ?? 'QRIS'}
            {order.paymentChannel ? ` · ${order.paymentChannel}` : ''}
          </span>
        </div>
        {order.status !== 'printed' && (
          <div className="pb-4">
            <div className="flex justify-between text-[11px] text-muted">
              <span>Progres cetak</span>
              <span>
                {order.pagesPrinted}/{order.totalPages}
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#ececec]">
              <div className="bg-cmy h-full rounded-full" style={{ width: `${(order.pagesPrinted / Math.max(1, order.totalPages)) * 100}%` }} />
            </div>
          </div>
        )}
      </div>
      <p className="mt-8 text-center text-[12px]">
        Struk dikirim ke WhatsApp <b>{order.phoneMasked}</b>
      </p>
    </MobileShell>
  );
}
