import { Check } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { CmyStripe, Logo } from '../../components/Logo';

/** Kanvas kiosk 1440×810 (ukuran frame Figma) yang diskalakan memenuhi layar sentuh. */
export function KioskStage({ children }: { children: ReactNode }) {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1440, window.innerHeight / 810));
    fit();
    // Layar kiosk selalu fullscreen. Browser hanya mengizinkannya setelah sentuhan, jadi diminta lagi tiap sentuhan bila sempat keluar.
    const full = () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    };
    window.addEventListener('resize', fit);
    window.addEventListener('pointerdown', full);
    return () => {
      window.removeEventListener('resize', fit);
      window.removeEventListener('pointerdown', full);
    };
  }, []);
  return (
    <div className="fixed inset-0 flex select-none items-center justify-center overflow-hidden bg-paper">
      <div className="relative shrink-0 overflow-hidden" style={{ width: 1440, height: 810, transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

export const STEPS = ['No HP', 'Upload', 'Pilih cetak', 'Bayar', 'Cetak'] as const;

/** Header kiosk gelap (Frame 13, tinggi 120) + stepper + strip CMY (Frame 487). */
export function KioskHeader({ step }: { step: number }) {
  return (
    <>
      <header className="flex h-[120px] items-center justify-between bg-night px-[70px]">
        <Logo tone="light" className="h-[64px]" />
        <ol className="flex items-center gap-3">
          {STEPS.map((label, i) => {
            const done = i < step;
            const current = i === step;
            return (
              <li
                key={label}
                className={`flex h-[38px] items-center gap-2.5 rounded-full px-[18px] text-[17px] font-semibold ${
                  done
                    ? 'border border-magenta bg-[#3a1a2c] text-white'
                    : current
                      ? 'border border-sky-400 bg-[#e8eef8] text-ink'
                      : 'bg-night-card text-white'
                }`}
              >
                {done && <Check className="h-4 w-4" strokeWidth={3} />}
                {current && <span className="h-3 w-3 rounded-full bg-yellow" />}
                {label}
              </li>
            );
          })}
        </ol>
      </header>
      <CmyStripe />
    </>
  );
}

type Variant = 'primary' | 'outline' | 'ghost' | 'danger';

/** Tombol bulat penuh (pill) seperti desain. */
export function KButton({
  variant = 'primary',
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-magenta text-white shadow-[0_10px_24px_-12px_rgba(211,47,125,.8)] active:bg-brand-700 disabled:bg-[#e7b9cf] disabled:shadow-none',
    outline: 'border border-ink bg-white text-ink active:bg-slate-50 disabled:border-line disabled:text-slate-300',
    ghost: 'text-magenta active:bg-brand-50',
    danger: 'border border-brand-200 bg-white text-magenta active:bg-brand-50',
  };
  return (
    <button
      className={`flex h-14 items-center justify-center gap-2 rounded-full px-8 text-[17px] font-semibold transition active:scale-[.98] disabled:cursor-not-allowed ${styles[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return <span className={`inline-block animate-spin rounded-full border-[3px] border-current border-r-transparent ${className}`} />;
}

/** Notifikasi singkat di bagian bawah layar kiosk */
export function KioskToast({ message, onClose }: { message: string | null; onClose: () => void }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onClose, 4500);
    return () => clearTimeout(t);
  }, [message, onClose]);
  if (!message) return null;
  return (
    <div className="absolute bottom-8 left-1/2 z-50 -translate-x-1/2 rounded-2xl bg-ink px-6 py-4 text-[17px] font-semibold text-white shadow-2xl">
      {message}
    </div>
  );
}
