import type { ReactNode } from 'react';

/** Kerangka halaman HP (lebar desain 375). */
export function MobileShell({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="min-h-full bg-[#ececef]">
      <div className="mx-auto flex min-h-dvh w-full max-w-[420px] flex-col bg-[#f7f7f8] px-5 pb-6 pt-8">
        <div className="flex-1">{children}</div>
        {footer && <div className="sticky bottom-0 bg-[#f7f7f8] pb-1 pt-4">{footer}</div>}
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
      className={`flex h-12 w-full items-center justify-center gap-2 rounded-full text-[14px] font-semibold transition active:scale-[.98] disabled:opacity-50 ${
        variant === 'primary' ? 'bg-magenta text-white' : 'border border-[#b9bbc4] bg-transparent text-ink'
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
