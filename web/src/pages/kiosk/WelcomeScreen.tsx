import { ArrowRight } from 'lucide-react';
import { Logo } from '../../components/Logo';
import { rupiah } from '../../lib/format';
import type { KioskInfo } from '../../types';

/** Layar Awal (putih) — sesuai frame "Layar Awal Putih". */
export function WelcomeScreen({ info, onStart }: { info: KioskInfo; onStart: () => void }) {
  const online = info.kiosk.active && info.kiosk.printerStatus === 'online';
  const t = info.tariff;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#f6f6f8] text-ink">
      <DotArc />

      {/* Frame 13 */}
      <div className="absolute left-[70px] top-[40px] flex h-[72px] w-[1300px] items-center justify-between">
        <Logo className="h-[68px]" />
        <div className="flex items-center gap-2.5 rounded-full bg-[#e6e7eb] px-5 py-2.5 text-[17px] font-medium">
          <span className={`h-2.5 w-2.5 rounded-full ${online ? 'bg-sky-400' : 'bg-red-500'}`} />
          {online ? 'Printer Online' : 'Printer Offline'}
        </div>
      </div>

      {/* Frame 12 */}
      <div className="absolute left-[70px] top-[248px] w-[695px]">
        <span className="inline-flex rounded-full bg-sun-50 px-4 py-1.5 text-[15px] font-medium text-sun-600">Self Printing</span>
        <h1 className="mt-5 text-[62px] font-bold leading-[1.07] tracking-tight">
          Print sendiri,
          <br />
          cetak tanpa antre.
        </h1>
        <p className="mt-6 text-[17px] text-muted">Upload dari HP, pilih warna, bayar, tercetak.</p>
        <button
          onClick={onStart}
          disabled={!online}
          className="mt-11 flex h-[56px] items-center gap-3 rounded-full bg-magenta px-8 text-[17px] font-semibold text-white ring-[5px] ring-brand-100 transition active:scale-[.98] disabled:bg-slate-400 disabled:ring-slate-200"
        >
          Mulai Cetak <ArrowRight className="h-5 w-5" />
        </button>
        {!online && (
          <p className="mt-5 text-[16px] text-red-600">
            Kiosk sedang dalam perawatan{info.kiosk.printerMessage ? `: ${info.kiosk.printerMessage}` : ''}. Silakan gunakan kiosk lain.
          </p>
        )}
      </div>

      {/* Vector 1 */}
      <div className="absolute left-[68px] top-[702px] h-px w-[1302px] bg-[#dcdde2]" />

      {/* Frame 8: tarif */}
      <div className="absolute left-[68px] top-[726px] flex h-[44px] items-center gap-4">
        {t.bw.active && (
          <PriceChip label="Hitam-putih" price={`${rupiah(t.bw.price)}/hal`}>
            <span className="h-2 w-2 rounded-full bg-ink" />
          </PriceChip>
        )}
        {t.color.active && (
          <PriceChip label="Berwarna" price={`${rupiah(t.color.price)}/hal`}>
            <span className="flex -space-x-0.5">
              <span className="h-2.5 w-2.5 rounded-full bg-sky-600" />
              <span className="h-2.5 w-2.5 rounded-full bg-magenta" />
              <span className="h-2.5 w-2.5 rounded-full bg-yellow" />
            </span>
          </PriceChip>
        )}
      </div>
      <p className="absolute left-[930px] top-[738px] w-[444px] text-right text-[15px] text-ink">
        Mendukung PDF, DOCX, JPG, PNG • Maks. {info.maxFileSizeMb} MB
      </p>
    </div>
  );
}

function PriceChip({ label, price, children }: { label: string; price: string; children: React.ReactNode }) {
  return (
    <div className="flex h-[44px] items-center gap-2.5 rounded-full bg-[#e6e7eb] px-5 text-[16px]">
      {children}
      <span className="text-[#3c3e48]">{label}</span>
      <span className="font-bold">{price}</span>
    </div>
  );
}

/**
 * Ilustrasi kanan: tiga busur titik (biru, magenta, kuning) yang memudar ke bawah,
 * meniru simbol logo dalam ukuran besar.
 */
function DotArc() {
  // pusat busur & radius per cincin
  const cx = 1258;
  const cy = 622;
  const rings = [
    { r: 405, color: '#4AA1DB', n: 14, size: [32, 13], from: 222, to: 62 },
    { r: 300, color: '#D32F7D', n: 12, size: [27, 8], from: 235, to: 58 },
    { r: 212, color: '#F6C547', n: 11, size: [24, 8], from: 245, to: 55 },
  ];
  const dots: { x: number; y: number; s: number; c: string; o: number }[] = [];
  for (const ring of rings) {
    // dari kiri bawah, melewati kiri, lalu naik ke kanan atas (sudut matematis, berlawanan arah jarum jam → searah)
    for (let i = 0; i < ring.n; i++) {
      const t = i / (ring.n - 1);
      const deg = ring.from + (ring.to - ring.from) * t;
      const rad = (deg * Math.PI) / 180;
      const x = cx + ring.r * Math.cos(rad);
      const y = cy - ring.r * Math.sin(rad);
      // titik terbesar di sisi kiri (sekitar 180°), mengecil ke ujung kanan atas
      const s = ring.size[0] - (ring.size[0] - ring.size[1]) * Math.pow(Math.max(0, (180 - deg) / (180 - ring.to)), 1.3);
      // memudar di bagian bawah
      const o = y > 560 ? Math.max(0.12, 1 - (y - 560) / 230) : 1;
      dots.push({ x, y, s, c: ring.color, o });
    }
  }
  return (
    <svg className="pointer-events-none absolute inset-0" width={1440} height={810} aria-hidden>
      {dots.map((d, i) => (
        <circle key={i} cx={d.x} cy={d.y} r={d.s} fill={d.c} opacity={d.o} />
      ))}
    </svg>
  );
}
