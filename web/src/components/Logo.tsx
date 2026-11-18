interface LogoProps {
  className?: string;
  /** warna teks wordmark */
  tone?: 'dark' | 'light';
  showMark?: boolean;
}

/** Logo Cetakin: simbol "C" dengan titik kuning (tinta) + wordmark. */
export function LogoMark({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="16" fill="var(--color-brand-600)" />
      <path d="M42 22.5a14 14 0 1 0 0 19" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" />
      <circle cx="45" cy="32" r="4" fill="var(--color-yellow)" />
    </svg>
  );
}

export function Logo({ className = '', tone = 'dark', showMark = true }: LogoProps) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      {showMark && <LogoMark className="h-[1.15em] w-[1.15em] shrink-0" />}
      <span className={`font-extrabold tracking-tight ${tone === 'light' ? 'text-white' : 'text-ink'}`}>
        cetak<span className="text-brand-500">in</span>
      </span>
    </div>
  );
}

/** Strip CMY 8px di bawah header kiosk (Frame 487 pada desain). */
export function CmyStripe({ className = '' }: { className?: string }) {
  return (
    <div className={`flex h-2 w-full ${className}`} aria-hidden>
      <div className="flex-1 bg-cyan" />
      <div className="flex-1 bg-magenta" />
      <div className="flex-1 bg-yellow" />
    </div>
  );
}
