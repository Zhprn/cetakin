import { AlertCircle, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Logo } from '../../components/Logo';
import { api, ApiError } from '../../lib/api';
import { rupiah, useCountdown } from '../../lib/format';
import type { Order } from '../../types';
import { MButton, MobileShell } from './MobileShell';
import { PaidView } from './UploadPage';

const CHANNELS = ['GoPay', 'OVO', 'DANA', 'ShopeePay', 'BCA', 'Mandiri'];

/**
 * Simulator pembayaran QRIS (mode PAYMENT_PROVIDER=mock).
 * Di produksi QR berisi string QRIS asli dari payment gateway dan halaman ini tidak dipakai.
 */
export default function PayPage() {
  const { orderId = '' } = useParams();
  const [params] = useSearchParams();
  const ref = params.get('ref') ?? '';
  const [order, setOrder] = useState<(Order & { mock: boolean }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [channel, setChannel] = useState('GoPay');
  const [paying, setPaying] = useState(false);
  const { seconds, label } = useCountdown(order?.expiresAt);

  useEffect(() => {
    api.get<Order & { mock: boolean }>(`/pay/${orderId}`, { ref }).then(setOrder).catch((e: ApiError) => setError(e.message));
  }, [orderId, ref]);

  const pay = async () => {
    setPaying(true);
    try {
      const o = await api.post<Order>(`/pay/${orderId}/simulate`, { channel, ref });
      setOrder((x) => (x ? { ...x, ...o } : x));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPaying(false);
    }
  };

  if (error || !order) {
    return (
      <MobileShell>
        <Logo className="h-[47px]" />
        <div className="mt-16 flex flex-col items-center text-center">
          {error ? <AlertCircle className="h-12 w-12 text-amber-500" /> : null}
          <p className="mt-3 text-sm text-muted">{error ?? 'Memuat tagihan…'}</p>
        </div>
      </MobileShell>
    );
  }
  if (order.status !== 'pending_payment') {
    if (['expired', 'cancelled'].includes(order.status)) {
      return (
        <MobileShell>
          <Logo className="h-[47px]" />
          <p className="mt-16 text-center text-sm text-muted">Tagihan #{order.id} {order.statusLabel.toLowerCase()}.</p>
        </MobileShell>
      );
    }
    return <PaidView order={order} />;
  }

  return (
    <MobileShell
      footer={
        <MButton onClick={pay} disabled={paying || seconds <= 0}>
          {paying ? 'Memproses…' : `Bayar ${rupiah(order.total)}`}
        </MButton>
      }
    >
      <div className="flex items-center justify-between">
        <Logo className="h-[40px]" />
        <span className="rounded-full bg-sun-50 px-2.5 py-1 text-[11px] font-bold text-sun-700">SIMULASI QRIS</span>
      </div>
      <div className="mt-8 rounded-2xl border border-[#c9ccd6] bg-white p-5 text-center">
        <p className="text-sm text-muted">Bayar ke</p>
        <p className="font-bold">Cetakin · {order.kiosk?.name}</p>
        <p className="mt-3 text-[34px] font-extrabold">{rupiah(order.total)}</p>
        <p className="text-xs text-muted">
          Order #{order.id} · berlaku {label}
        </p>
      </div>
      <p className="mt-6 text-sm font-semibold">Bayar dengan</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {CHANNELS.map((c) => (
          <button
            key={c}
            onClick={() => setChannel(c)}
            className={`h-11 rounded-xl border text-sm font-semibold ${channel === c ? 'border-magenta bg-brand-50 text-magenta' : 'border-line'}`}
          >
            {c}
          </button>
        ))}
      </div>
      <p className="mt-6 flex items-center gap-1.5 text-xs text-muted">
        <ShieldCheck className="h-4 w-4" /> Mode demo: tidak ada dana yang ditarik.
      </p>
    </MobileShell>
  );
}
