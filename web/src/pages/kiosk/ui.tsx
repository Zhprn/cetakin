import { Check } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { CmyStripe, Logo } from '../../components/Logo';

/** Kanvas kiosk 1440×810 (ukuran frame Figma) yang diskalakan memenuhi layar sentuh. */
export function KioskStage({ children, dark }: { children: ReactNode; dark?: boolean }) {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1440, window.innerHeight / 810));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  return (
    <div className={`fixed inset-0 flex select-none items-center justify-center overflow-hidden ${dark ? 'bg-night' : 'bg-white'}`}>
      <div className="relative shrink-0 overflow-hidden" style={{ width: 1440, height: 810, transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

export const STEPS = ['No HP', 'Upload', 'Pilih cetak', 'Bayar', 'Cetak'] as const;

/** Header kiosk (Frame 13, tinggi 120) + stepper + strip CMY. */
export function KioskHeader({ step }: { step: number }) {
  return (
    <>
      <header className="flex h-[120px] items-center justify-between bg-white px-[70px]">
        <Logo className="text-[46px]" />
        <ol className="flex items-center gap-3">
          {STEPS.map((label, i) => {
            const done = i < step;
            const current = i === step;
            return (
              <li
                key={label}
                className={`flex h-[38px] items-center gap-2 rounded-full px-4 text-[17px] font-semibold ${
                  done
                    ? 'bg-brand-50 text-brand-700'
                    : current
                      ? 'bg-brand-600 text-white shadow-[0_6px_16px_-6px_rgba(31,87,230,.6)]'
                      : 'border border-line text-muted'
                }`}
              >
                {done ? (
                  <Check className="h-5 w-5" strokeWidth={3} />
                ) : current ? (
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-xs text-brand-700">{i + 1}</span>
                ) : null}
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

export function KButton({
  variant = 'primary',
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-brand-600 text-white active:bg-brand-700 disabled:bg-slate-300',
    outline: 'border-2 border-line bg-white text-ink active:bg-slate-50 disabled:text-slate-300',
    ghost: 'text-brand-700 active:bg-brand-50',
    danger: 'border-2 border-red-200 bg-white text-red-600 active:bg-red-50',
  };
  return (
    <button
      className={`flex h-14 items-center justify-center gap-2 rounded-2xl px-6 text-[18px] font-bold transition active:scale-[.98] disabled:cursor-not-allowed ${styles[variant]} ${className}`}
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
