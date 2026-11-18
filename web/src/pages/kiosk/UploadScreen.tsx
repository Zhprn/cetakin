import { CheckCircle2, Clock, FileText, RefreshCw } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useCountdown } from '../../lib/format';
import type { Session } from '../../types';
import { KButton, Spinner } from './ui';

interface Props {
  session: Session;
  onCancel: () => void;
  onExtend: () => void;
}

const steps = [
  'Buka kamera HP atau QR Scanner, arahkan ke kode QR di samping',
  'Pilih file PDF, DOCX, atau gambar dari penyimpanan HP',
  'Tekan tombol "Kirim ke kiosk" di layar HP Anda',
];

/** QR Upload: pelanggan scan QR untuk mengirim dokumen dari HP. */
export function UploadScreen({ session, onCancel, onExtend }: Props) {
  const { seconds, label } = useCountdown(session.expiresAt);
  const expired = seconds <= 0;
  const docs = session.documents;

  return (
    <div className="absolute left-[70px] top-[220px] flex h-[508px] w-[1300px] justify-between">
      <div className="flex w-[700px] flex-col">
        <h2 className="text-[44px] font-extrabold tracking-tight">Scan untuk upload dokumen</h2>
        <ol className="mt-8 space-y-5">
          {steps.map((s, i) => (
            <li key={i} className="flex items-start gap-5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[22px] font-extrabold text-brand-700">
                {i + 1}
              </span>
              <span className="pt-2 text-[21px] leading-snug">{s}</span>
            </li>
          ))}
        </ol>

        <div className="mt-8 rounded-2xl bg-slate-50 px-6 py-4">
          {docs.length === 0 ? (
            <div className="flex items-center gap-3 text-[19px] font-semibold text-brand-700">
              <Spinner /> Menunggu dokumen dari {session.phoneMasked}…
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-3 text-[18px] font-semibold text-brand-700">
                <Spinner /> {docs.length} dokumen diterima, menunggu "Kirim ke kiosk"…
              </div>
              <ul className="mt-2 space-y-1">
                {docs.slice(0, 3).map((d) => (
                  <li key={d.id} className="flex items-center gap-2 text-[16px] text-muted">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <FileText className="h-4 w-4" /> {d.name} · {d.pages} hal
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <KButton variant="outline" className="mt-auto w-[194px]" onClick={onCancel}>
          Batal
        </KButton>
      </div>

      <div className="flex w-[480px] flex-col items-center justify-center rounded-[32px] border border-line bg-white p-8 shadow-[0_30px_60px_-30px_rgba(15,23,42,.35)]">
        <div className="relative rounded-3xl border-2 border-brand-100 p-5">
          <QRCodeSVG value={session.uploadUrl} size={300} level="M" className={expired ? 'opacity-10' : ''} />
          {expired && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
              <p className="text-[20px] font-bold">QR kedaluwarsa</p>
              <KButton onClick={onExtend} className="h-12 text-[16px]">
                <RefreshCw className="h-5 w-5" /> Perbarui QR
              </KButton>
            </div>
          )}
        </div>
        <div className={`mt-6 flex items-center gap-2 rounded-full px-5 py-2 text-[18px] font-bold ${seconds < 60 ? 'bg-red-50 text-red-600' : 'bg-brand-50 text-brand-700'}`}>
          <Clock className="h-5 w-5" /> QR berlaku {label}
        </div>
        <p className="mt-3 text-[16px] text-muted">{session.shortUrl}</p>
      </div>
    </div>
  );
}
