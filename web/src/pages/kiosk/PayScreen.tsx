import { RefreshCw } from 'lucide-react';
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
        <h2 className="text-[32px] font-bold tracking-tight">Tagihan</h2>
        <div className="mt-6 rounded-2xl border border-[#c9ccd6] bg-white px-[17px] py-6 text-[16px] shadow-[0_24px_48px_-32px_rgba(19,20,28,.35)]">
          {order.bwPages > 0 && <Line dot="bg-ink" label="Hitam-putih" value={`${order.bwPages} hal`} />}
          {order.colorPages > 0 && <Line dot="bg-magenta" label="Berwarna" value={`${order.colorPages} hal`} />}
          <Line label={formula} value={rupiah(order.subtotal)} muted />
          {order.discount > 0 && <Line label={`Promo ${order.promoName ?? ''}`} value={`- ${rupiah(order.discount)}`} muted />}
          <Line label="Biaya layanan" value={rupiah(order.serviceFee)} muted />
          <div className="mt-4 flex items-center justify-between border-t border-line pt-6">
            <span className="font-semibold">Total Pembayaran</span>
            <span className="text-[32px] font-semibold">{rupiah(order.total)}</span>
          </div>
        </div>
        <p className="mt-6 text-[16px] text-[#3c3e48]">
          Order #{order.id} · {order.phoneMasked}
        </p>
        <KButton variant="outline" className="mt-auto w-[194px] border-line" onClick={onCancel} disabled={busy}>
          Batalkan
        </KButton>
      </div>

      <div className="flex w-[638px] flex-col items-center rounded-[24px] border border-[#c9ccd6] bg-white px-10 pt-[26px] shadow-[0_24px_48px_-32px_rgba(19,20,28,.35)]">
        <h3 className="w-full text-center text-[24px] font-bold">Scan QRIS untuk bayar</h3>
        <div className="mt-[26px] flex w-[304px] flex-col items-center rounded-2xl border border-sky-400 p-[17px]">
          <div className="relative flex h-[272px] w-[270px] items-center justify-center rounded-xl border-2 border-ink">
            {order.qrString && <QRCodeSVG value={order.qrString} size={232} level="M" fgColor="#13141c" className={expired ? 'opacity-10' : ''} />}
            {expired && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center">
                <p className="text-[18px] font-bold">QRIS kedaluwarsa</p>
                <KButton onClick={onRegenerate} disabled={busy} className="h-12 px-6 text-[15px]">
                  {busy ? <Spinner /> : <><RefreshCw className="h-5 w-5" /> Buat QRIS baru</>}
                </KButton>
              </div>
            )}
          </div>
          <p className="mt-4 text-[18px] text-[#5b5e6a]">QRIS · NMID {nmid}</p>
        </div>
        <p className="mt-[38px] text-center text-[16px]">Semua e-wallet &amp; m-banking (GoPay, OVO, DANA, BCA, Mandiri)</p>
        <span className={`mt-4 flex h-12 items-center rounded-xl px-6 text-[19px] font-semibold ${seconds < 60 ? 'bg-red-50 text-red-600' : 'bg-sun-50 text-sun-600'}`}>
          Berlaku {label}
        </span>
        <p className="mt-4 text-[14px] text-[#5b5e6a]">Cetak dimulai otomatis setelah lunas.</p>
      </div>
    </div>
  );
}

function Line({ label, value, muted, dot }: { label: string; value: string; muted?: boolean; dot?: string }) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <span className={`flex items-center gap-2.5 ${muted ? 'text-[#3c3e48]' : ''}`}>
        {dot && <span className={`h-4 w-4 rounded-full ${dot}`} />}
        {label}
      </span>
      <span className={muted ? '' : 'font-semibold'}>{value}</span>
    </div>
  );
}
