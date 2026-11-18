import { CheckCircle2, FileText, RefreshCw } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { CmyDots } from '../../components/Logo';
import { useCountdown } from '../../lib/format';
import type { Session } from '../../types';
import { KButton } from './ui';

interface Props {
  session: Session;
  onCancel: () => void;
  onExtend: () => void;
}

const steps: { color: string; text: React.ReactNode }[] = [
  { color: 'bg-sky-400', text: 'Buka kamera HP atau QR Scanner, arahkan ke kode QR di samping' },
  {
    color: 'bg-magenta',
    text: (
      <>
        Pilih file <b>PDF, DOCX, atau gambar</b> dari penyimpanan HP
      </>
    ),
  },
  {
    color: 'bg-yellow',
    text: (
      <>
        Tekan tombol <b>"Kirim ke kiosk"</b> di layar HP Anda
      </>
    ),
  },
];

/** QR Upload: pelanggan scan QR untuk mengirim dokumen dari HP. */
export function UploadScreen({ session, onCancel, onExtend }: Props) {
  const { seconds, label } = useCountdown(session.expiresAt);
  const expired = seconds <= 0;
  const docs = session.documents;
  // Hanya tampilkan domain + kode kiosk sebagai penanda; link upload sebenarnya berisi token rahasia di dalam QR
  const host = new URL(session.uploadUrl).host;

  return (
    <div className="absolute left-[70px] top-[214px] flex w-[1300px] justify-between">
      <div className="flex w-[644px] flex-col">
        <h2 className="text-[40px] font-bold tracking-tight">Scan untuk upload dokumen</h2>
        <ol className="mt-4 space-y-2.5">
          {steps.map((s, i) => (
            <li key={i} className="flex h-[81px] items-center gap-3 rounded-2xl border border-line bg-white px-5 text-[16px]">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[16px] font-semibold text-white ${s.color}`}>{i + 1}</span>
              <span>{s.text}</span>
            </li>
          ))}
        </ol>

        <div className="mt-8 flex min-h-[72px] items-center rounded-2xl border border-[#a9acbb] bg-paper px-5 py-3 text-[16px]">
          {docs.length === 0 ? (
            <div className="flex items-center gap-3">
              <CmyDots animate /> Menunggu dokumen dari {session.phoneMasked}…
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-3 font-semibold">
                <CmyDots animate /> {docs.length} dokumen diterima, menunggu "Kirim ke kiosk"…
              </div>
              <ul className="mt-1.5 space-y-0.5">
                {docs.slice(0, 3).map((d) => (
                  <li key={d.id} className="flex items-center gap-2 text-[14px] text-muted">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <FileText className="h-4 w-4" /> {d.name} · {d.pages} hal
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="mt-8 flex items-center gap-4">
          <KButton variant="outline" className="w-[110px] px-0" onClick={onCancel}>
            Batal
          </KButton>
          <span className={`flex h-14 items-center rounded-full px-6 text-[17px] font-semibold ${seconds < 60 ? 'bg-red-50 text-red-600' : 'bg-sun-50 text-sun-600'}`}>
            QR berlaku {label}
          </span>
        </div>
      </div>

      {/* Kolom QR selebar area kanan (Frame 27) agar QR & keterangan selalu di tengah */}
      <div className="mt-[88px] flex w-[560px] flex-col items-center">
        <div className="relative rounded-[18px] border-2 border-ink bg-white p-[18px] shadow-[0_30px_60px_-30px_rgba(19,20,28,.35)]">
          <QRCodeSVG value={session.uploadUrl} size={256} level="M" fgColor="#13141c" className={expired ? 'opacity-10' : ''} />
          {expired && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
              <p className="text-[19px] font-bold">QR kedaluwarsa</p>
              <KButton onClick={onExtend} className="h-12 px-6 text-[15px]">
                <RefreshCw className="h-5 w-5" /> Perbarui QR
              </KButton>
            </div>
          )}
        </div>
        <p className="mt-4 max-w-full truncate whitespace-nowrap text-center text-[18px] text-[#5b5e6a]" title={host}>
          {host}
        </p>
        <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#dfe7ef] px-3 py-1 text-[14px] font-semibold text-ink">
          <span className="h-2 w-2 rounded-full bg-sky-400" /> Kiosk {session.kiosk.code}
        </span>
      </div>
    </div>
  );
}
