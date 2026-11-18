import type { ReactNode } from 'react';

/** Kerangka halaman HP (lebar desain 375). */
export function MobileShell({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="min-h-full bg-slate-100">
      <div className="mx-auto flex min-h-dvh w-full max-w-[420px] flex-col bg-white px-5 pb-6 pt-8 shadow-sm">
        <div className="flex-1">{children}</div>
        {footer && <div className="sticky bottom-0 bg-white pt-4">{footer}</div>}
      </div>
    </div>
  );
}

export function MButton({
  children,
  variant = 'primary',
  className = '',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'outline' }) {
  return (
    <button
      className={`flex h-12 w-full items-center justify-center gap-1.5 rounded-xl text-[15px] font-bold transition active:scale-[.98] disabled:opacity-50 ${
        variant === 'primary' ? 'bg-brand-600 text-white' : 'border border-line bg-white text-ink'
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
