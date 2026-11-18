import { Clock, RefreshCw } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { rupiah, useCountdown } from '../../lib/format';
import type { Order } from '../../types';
import { KButton, Spinner } from './ui';

interface Props {
  order: Order;
  busy: boolean;
  onCancel: () => void;
  onRegenerate: () => void;
  nmid: string;
}

/** QR Bayar: rincian tagihan + QRIS. Cetak dimulai otomatis setelah lunas. */
export function PayScreen({ order, busy, nmid, onCancel, onRegenerate }: Props) {
  const { seconds, label } = useCountdown(order.expiresAt);
  const expired = order.status === 'expired' || seconds <= 0;
  const formula = [
    order.bwPages ? `${order.bwPages} × ${rupiah(order.priceBw)}` : null,
    order.colorPages ? `${order.colorPages} × ${rupiah(order.priceColor)}` : null,
  ]
    .filter(Boolean)
    .join(' + ');

  return (
    <div className="absolute left-[70px] top-[160px] flex h-[616px] w-[1300px] justify-between">
      <div className="flex w-[630px] flex-col">
        <h2 className="text-[32px] font-extrabold tracking-tight">Tagihan</h2>
        <div className="mt-6 rounded-[24px] border border-line bg-white p-7 text-[19px]">
          {order.bwPages > 0 && <Line label="Hitam-putih" value={`${order.bwPages} hal`} />}
          {order.colorPages > 0 && <Line label="Berwarna" value={`${order.colorPages} hal`} />}
          <Line label={formula} value={rupiah(order.subtotal)} muted />
          {order.discount > 0 && <Line label={`Promo ${order.promoName ?? ''}`} value={`- ${rupiah(order.discount)}`} accent />}
          <Line label="Biaya layanan" value={rupiah(order.serviceFee)} muted />
          <div className="mt-4 flex items-center justify-between border-t border-dashed border-slate-300 pt-5">
            <span className="font-bold">Total Pembayaran</span>
            <span className="text-[40px] font-extrabold text-brand-700">{rupiah(order.total)}</span>
          </div>
        </div>
        <p className="mt-6 text-[17px] text-muted">
          Order #{order.id} · {order.phoneMasked}
        </p>
        <KButton variant="outline" className="mt-auto w-[194px]" onClick={onCancel} disabled={busy}>
          Batalkan
        </KButton>
      </div>

      <div className="flex w-[638px] flex-col items-center rounded-[32px] border border-line bg-white px-10 pt-[26px] shadow-[0_30px_60px_-30px_rgba(15,23,42,.35)]">
        <h3 className="w-full text-center text-[22px] font-bold">Scan QRIS untuk bayar</h3>
        <div className="mt-[39px] flex w-[304px] flex-col items-center rounded-3xl border-2 border-slate-200 p-[17px]">
          <div className="relative flex h-[272px] w-[270px] items-center justify-center">
            {order.qrString && <QRCodeSVG value={order.qrString} size={262} level="M" className={expired ? 'opacity-10' : ''} />}
            {expired && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center">
                <p className="text-[19px] font-bold">QRIS kedaluwarsa</p>
                <KButton onClick={onRegenerate} disabled={busy} className="h-12 text-[16px]">
                  {busy ? <Spinner /> : <><RefreshCw className="h-5 w-5" /> Buat QRIS baru</>}
                </KButton>
              </div>
            )}
          </div>
          <p className="mt-4 text-[17px] font-bold tracking-wide">QRIS · NMID {nmid}</p>
        </div>
        <p className="mt-[38px] text-center text-[16px] text-muted">Semua e-wallet &amp; m-banking (GoPay, OVO, DANA, BCA, Mandiri)</p>
        <div
          className={`mt-4 flex h-12 items-center gap-2 rounded-full px-6 text-[19px] font-bold ${
            seconds < 60 ? 'bg-red-50 text-red-600' : 'bg-brand-50 text-brand-700'
          }`}
        >
          <Clock className="h-5 w-5" /> Berlaku {label}
        </div>
        <p className="mt-4 text-[14px] text-muted">Cetak dimulai otomatis setelah lunas.</p>
      </div>
    </div>
  );
}

function Line({ label, value, muted, accent }: { label: string; value: string; muted?: boolean; accent?: boolean }) {
  return (
    <div className={`flex justify-between py-1.5 ${accent ? 'text-emerald-700' : ''}`}>
      <span className={muted ? 'text-muted' : 'font-semibold'}>{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}
