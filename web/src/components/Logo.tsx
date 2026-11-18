interface LogoProps {
  /** Ukur dengan tinggi, mis. "h-16". Lebar mengikuti rasio logo (628:218). */
  className?: string;
  /** dark = teks hitam (latar terang), light = teks putih (header/sidebar gelap) */
  tone?: 'dark' | 'light';
}

/** Logo resmi PT Cetakin Gralana Prima (g10.svg). */
export function Logo({ className = 'h-12', tone = 'dark' }: LogoProps) {
  return (
    <img
      src={tone === 'light' ? '/logo-light.svg' : '/logo.svg'}
      alt="PT Cetakin Gralana Prima"
      className={`w-auto shrink-0 select-none ${className}`}
      draggable={false}
    />
  );
}

/** Strip CMY 8px di bawah header kiosk (Frame 487): biru · magenta · kuning. */
export function CmyStripe({ className = '' }: { className?: string }) {
  return (
    <div className={`flex h-2 w-full ${className}`} aria-hidden>
      <div className="flex-1 bg-cyan" />
      <div className="flex-1 bg-magenta" />
      <div className="flex-1 bg-yellow" />
    </div>
  );
}

/** Tiga titik CMY (indikator "menunggu" pada desain). */
export function CmyDots({ animate, className = '' }: { animate?: boolean; className?: string }) {
  const c = ['bg-sky-600', 'bg-magenta', 'bg-yellow'];
  return (
    <span className={`inline-flex items-center gap-1 ${className}`} aria-hidden>
      {c.map((x, i) => (
        <span key={x} className={`h-2.5 w-2.5 rounded-full ${x} ${animate ? 'dot-bounce' : ''}`} style={animate ? { animationDelay: `${i * 0.15}s` } : undefined} />
      ))}
    </span>
  );
}

/** Ikon sukses: lingkaran hijau dengan centang + titik CMY di sekitarnya (Lunas, Dokumen Terkirim). */
export function SuccessBadge({ size = 62 }: { size?: number }) {
  return (
    <div className="relative" style={{ width: size + 50, height: size + 40 }} aria-hidden>
      <span className="absolute left-0 top-[28%] h-3.5 w-3.5 rounded-full bg-yellow" />
      <span className="absolute right-1 top-0 h-3.5 w-3.5 rounded-full bg-sky-600" />
      <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full bg-magenta" />
      <span
        className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#34c759] text-white"
        style={{ width: size, height: size }}
      >
        <svg viewBox="0 0 24 24" className="h-1/2 w-1/2" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </span>
    </div>
  );
}
