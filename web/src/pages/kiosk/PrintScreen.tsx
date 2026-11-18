import { AlertTriangle, CheckCircle2, Lock, Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Order } from '../../types';
import { KButton } from './ui';

const RETURN_SECONDS = 15;

/** Lunas: progres cetak, lalu kembali ke layar awal dalam 15 detik. */
export function PrintScreen({ order, printed, onDone }: { order: Order; printed: number; onDone: () => void }) {
  const total = order.totalPages;
  const done = order.status === 'printed';
  const failed = order.status === 'print_failed' || order.status === 'print_paused';
  const pct = total ? Math.min(100, Math.round((printed / total) * 100)) : 0;
  const [left, setLeft] = useState(RETURN_SECONDS);

  useEffect(() => {
    if (!done) return;
    setLeft(RETURN_SECONDS);
    const t = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(t);
  }, [done]);
  useEffect(() => {
    if (done && left <= 0) onDone();
  }, [done, left, onDone]);

  return (
    <div className="absolute left-[290px] top-[180px] flex min-h-[478px] w-[860px] flex-col items-center rounded-[32px] border border-line bg-white px-14 py-9 text-center shadow-[0_30px_60px_-30px_rgba(15,23,42,.35)]">
      <div className={`flex h-20 w-20 items-center justify-center rounded-full ${failed ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}`}>
        {failed ? <AlertTriangle className="h-11 w-11" /> : done ? <CheckCircle2 className="h-11 w-11" /> : <Printer className="h-10 w-10 animate-pulse" />}
      </div>
      <h2 className="mt-5 text-[30px] font-extrabold tracking-tight">
        {failed ? 'Pembayaran berhasil, cetak tertunda' : done ? 'Cetak selesai, silakan ambil dokumen' : 'Pembayaran berhasil, sedang mencetak'}
      </h2>
      <p className="mt-2 text-[17px] text-muted">
        Order #{order.id} •{' '}
        {failed
          ? `${order.failureReason ?? 'Printer bermasalah'}. Petugas sudah dinotifikasi dan akan membantu Anda.`
          : 'Jangan tinggalkan kiosk hingga seluruh halaman selesai.'}
      </p>

      <div className="mt-8 w-full rounded-2xl bg-slate-50 p-6 text-left">
        <div className="flex items-baseline justify-between">
          <span className="text-[18px] font-semibold">Mencetak Halaman</span>
          <span className="text-[30px] font-extrabold text-brand-700">
            {printed} / {total}
          </span>
        </div>
        <div className="mt-3 h-3 overflow-hidden rounded-full bg-slate-200">
          <div
            className={`h-full rounded-full transition-[width] duration-500 ${failed ? 'bg-amber-500' : 'bg-[linear-gradient(90deg,var(--color-cyan),var(--color-brand-500))]'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="mt-4 text-[16px] text-muted">Ambil hasil di slot output bawah. Struk dikirim ke WhatsApp Anda.</p>
      </div>

      <p className="mt-5 flex items-center gap-2 text-[14px] text-muted">
        <Lock className="h-4 w-4" /> File dihapus otomatis setelah selesai · kembali ke layar awal dalam {done ? left : RETURN_SECONDS} detik
      </p>
      <KButton className="mt-6 w-[260px]" disabled={!done && !failed} onClick={onDone}>
        Selesai
      </KButton>
    </div>
  );
}
