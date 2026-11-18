import { ArrowRight, Printer } from 'lucide-react';
import { CmyStripe, Logo, LogoMark } from '../../components/Logo';
import { rupiah } from '../../lib/format';
import type { KioskInfo } from '../../types';

/** Layar Awal (Hitam / Putih sesuai tema kiosk). */
export function WelcomeScreen({ info, onStart }: { info: KioskInfo; onStart: () => void }) {
  const dark = info.kiosk.theme === 'dark';
  const online = info.kiosk.active && info.kiosk.printerStatus === 'online';
  const t = info.tariff;

  return (
    <div className={`relative h-full w-full ${dark ? 'bg-night text-white' : 'bg-white text-ink'}`}>
      {/* Ilustrasi besar di kanan (logo-cetakin 2, 722×727) */}
      <Illustration dark={dark} />

      {/* Frame 13 */}
      <div className="absolute left-[70px] top-[40px] flex h-[72px] w-[1300px] items-center justify-between">
        <Logo className="text-[46px]" tone={dark ? 'light' : 'dark'} />
        <div
          className={`flex items-center gap-2.5 rounded-full px-5 py-2.5 text-[17px] font-semibold ${
            online ? (dark ? 'bg-emerald-400/15 text-emerald-300' : 'bg-emerald-50 text-emerald-700') : dark ? 'bg-red-400/15 text-red-300' : 'bg-red-50 text-red-600'
          }`}
        >
          <span className="relative flex h-3 w-3">
            {online && <span className="pulse-ring absolute inset-0 rounded-full bg-emerald-400" />}
            <span className={`relative h-3 w-3 rounded-full ${online ? 'bg-emerald-400' : 'bg-red-400'}`} />
          </span>
          {online ? 'Printer Online' : 'Printer Offline'}
        </div>
      </div>

      {/* Frame 12 */}
      <div className="absolute left-[70px] top-[248px] w-[695px]">
        <p className={`text-[20px] font-bold uppercase tracking-[.2em] ${dark ? 'text-brand-300' : 'text-brand-600'}`}>Self Printing</p>
        <h1 className="mt-4 text-[68px] font-extrabold leading-[1.05] tracking-tight">
          Print sendiri,
          <br />
          cetak tanpa antre.
        </h1>
        <p className={`mt-5 text-[24px] ${dark ? 'text-slate-300' : 'text-muted'}`}>Upload dari HP, pilih warna, bayar, tercetak.</p>
        <button
          onClick={onStart}
          disabled={!online}
          className="mt-9 flex h-[72px] items-center gap-3 rounded-2xl bg-brand-600 px-10 text-[24px] font-bold text-white shadow-[0_18px_40px_-14px_rgba(47,107,255,.8)] transition active:scale-[.98] disabled:bg-slate-500 disabled:shadow-none"
        >
          Mulai Cetak <ArrowRight className="h-7 w-7" />
        </button>
        {!online && (
          <p className={`mt-4 text-[17px] ${dark ? 'text-red-300' : 'text-red-600'}`}>
            Kiosk sedang dalam perawatan{info.kiosk.printerMessage ? `: ${info.kiosk.printerMessage}` : ''}. Silakan gunakan kiosk lain.
          </p>
        )}
      </div>

      {/* Vector 1 */}
      <div className={`absolute left-[68px] top-[702px] h-px w-[1302px] ${dark ? 'bg-night-line' : 'bg-line'}`} />

      {/* Frame 8: tarif */}
      <div className="absolute left-[68px] top-[726px] flex h-[44px] items-center gap-3">
        {t.bw.active && <PriceChip dark={dark} label="Hitam-putih" price={`${rupiah(t.bw.price)}/hal`} swatch="bg-slate-900 ring-1 ring-white/40" />}
        {t.color.active && (
          <PriceChip dark={dark} label="Berwarna" price={`${rupiah(t.color.price)}/hal`} swatch="bg-[conic-gradient(var(--color-cyan),var(--color-magenta),var(--color-yellow),var(--color-cyan))]" />
        )}
      </div>
      <p className={`absolute left-[978px] top-[738px] w-[396px] text-right text-[16px] ${dark ? 'text-slate-400' : 'text-muted'}`}>
        Mendukung PDF, DOCX, JPG, PNG • Maks. {info.maxFileSizeMb} MB
      </p>
      <CmyStripe className="absolute bottom-0 left-0" />
    </div>
  );
}

function PriceChip({ dark, label, price, swatch }: { dark: boolean; label: string; price: string; swatch: string }) {
  return (
    <div className={`flex h-[44px] items-center gap-3 rounded-full px-4 text-[17px] ${dark ? 'bg-night-card' : 'bg-slate-100'}`}>
      <span className={`h-4 w-4 rounded-full ${swatch}`} />
      <span className={dark ? 'text-slate-300' : 'text-muted'}>{label}</span>
      <span className="font-bold">{price}</span>
    </div>
  );
}

function Illustration({ dark }: { dark: boolean }) {
  return (
    <div className="pointer-events-none absolute left-[815px] top-[150px] h-[530px] w-[625px]">
      <div className={`absolute inset-0 rounded-full ${dark ? 'bg-brand-600/20' : 'bg-brand-50'} blur-3xl`} />
      {/* Lembar kertas */}
      <div className="absolute left-[150px] top-[40px] h-[300px] w-[230px] -rotate-12 rounded-3xl bg-white shadow-2xl ring-1 ring-black/5">
        <div className="m-7 space-y-3">
          <div className="h-4 w-2/3 rounded bg-slate-800" />
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-2.5 rounded bg-slate-200" style={{ width: `${90 - i * 7}%` }} />
          ))}
          <div className="mt-4 h-20 rounded-xl bg-[linear-gradient(135deg,var(--color-cyan),var(--color-magenta),var(--color-yellow))] opacity-80" />
        </div>
      </div>
      <div className="absolute left-[330px] top-[90px] h-[300px] w-[230px] rotate-6 rounded-3xl bg-white shadow-2xl ring-1 ring-black/5">
        <div className="m-7 space-y-3">
          <div className="h-4 w-1/2 rounded bg-brand-600" />
          {[...Array(8)].map((_, i) => (
            <div key={i} className="h-2.5 rounded bg-slate-200" style={{ width: `${95 - (i % 3) * 12}%` }} />
          ))}
        </div>
      </div>
      {/* Printer */}
      <div className={`absolute left-[70px] top-[320px] h-[200px] w-[500px] rounded-[44px] ${dark ? 'bg-night-card ring-1 ring-night-line' : 'bg-white ring-1 ring-line'} shadow-2xl`}>
        <div className={`mx-auto mt-8 h-4 w-[380px] rounded-full ${dark ? 'bg-night' : 'bg-slate-100'}`} />
        <div className="absolute bottom-10 left-12 flex items-center gap-5">
          <LogoMark className="h-20 w-20" />
          <div className="space-y-2">
            <div className={`h-3 w-40 rounded ${dark ? 'bg-night-line' : 'bg-slate-200'}`} />
            <div className={`h-3 w-28 rounded ${dark ? 'bg-night-line' : 'bg-slate-200'}`} />
          </div>
        </div>
        <Printer className={`absolute bottom-10 right-12 h-14 w-14 ${dark ? 'text-brand-300' : 'text-brand-500'}`} />
      </div>
    </div>
  );
}
