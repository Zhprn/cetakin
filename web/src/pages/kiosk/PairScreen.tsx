import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Logo } from '../../components/Logo';
import { KButton } from './ui';

/**
 * Pemasangan perangkat kiosk. Layar kiosk tidak bisa dipakai tanpa kunci perangkat
 * yang dibuat super admin di Dashboard → Pengaturan → Kiosk & printer → "Pasangkan".
 */
export function PairScreen({ code, hadKey, onPair }: { code: string; hadKey: boolean; onPair: (key: string) => void }) {
  const [key, setKey] = useState('');
  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-paper px-20 text-center">
      <Logo className="h-[72px]" />
      <div className="mt-10 flex h-20 w-20 items-center justify-center rounded-full bg-sky-50 text-sky-600">
        <ShieldCheck className="h-10 w-10" />
      </div>
      <h1 className="mt-6 text-[36px] font-extrabold tracking-tight">{hadKey ? 'Kunci perangkat tidak valid' : 'Perangkat belum dipasangkan'}</h1>
      <p className="mt-3 max-w-[760px] text-[19px] text-muted">
        Kiosk <b>{code}</b> membutuhkan kunci perangkat. Buka Dashboard Admin → Pengaturan → Kiosk &amp; printer → <b>Pasangkan</b>, lalu buka
        link pemasangan di layar ini atau tempel kuncinya di bawah.
      </p>
      <form
        className="mt-8 flex w-[760px] gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (key.trim()) onPair(key);
        }}
      >
        <input
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="ck_…"
          autoComplete="off"
          spellCheck={false}
          className="h-14 flex-1 rounded-[14px] border border-line bg-white px-5 font-mono text-[17px] outline-none focus:border-magenta"
        />
        <KButton type="submit" className="w-[200px]" disabled={!key.trim()}>
          Pasangkan
        </KButton>
      </form>
    </div>
  );
}
