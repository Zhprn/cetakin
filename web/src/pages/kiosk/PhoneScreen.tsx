import { ArrowRight, Delete } from 'lucide-react';
import { useState } from 'react';
import { groupPhone } from '../../lib/format';
import { KButton, Spinner } from './ui';

interface Props {
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: (phone: string) => void;
}

/** Masukan No HP dengan keypad layar sentuh. */
export function PhoneScreen({ busy, error, onCancel, onSubmit }: Props) {
  const [digits, setDigits] = useState('');
  const valid = /^08\d{8,11}$/.test(digits);

  const press = (k: string) => {
    if (k === 'C') return setDigits('');
    if (k === 'del') return setDigits((d) => d.slice(0, -1));
    setDigits((d) => (d.length >= 13 ? d : d + k));
  };

  return (
    <div className="absolute left-[70px] top-[240px] flex h-[400px] w-[1300px] items-start justify-between">
      <div className="mt-[38px] flex w-[640px] flex-col">
        <h2 className="text-[40px] font-bold tracking-tight">Masukkan nomor HP</h2>
        <p className="mt-3 text-[17px] text-[#3c3e48]">Untuk kirim struk dan menghubungi bila ada kendala cetak.</p>
        <label className="mt-12 text-[16px] font-semibold">Nomor WhatsApp</label>
        <div
          className={`mt-3 flex h-[72px] items-center rounded-[14px] border bg-white px-5 text-[26px] font-medium tracking-wide ${
            error ? 'border-red-400 bg-red-50' : 'border-magenta'
          }`}
        >
          {digits ? groupPhone(digits) : <span className="text-[#b3b5bd]">0812 3456 4471</span>}
          <span className="ml-0.5 h-8 w-[2px] animate-pulse bg-magenta" />
        </div>
        <p className={`mt-2 h-6 text-[15px] ${error ? 'text-red-600' : 'text-muted'}`}>
          {error ?? (digits && !valid ? 'Nomor diawali 08, 10–13 digit' : '')}
        </p>
        <div className="mt-2 flex gap-4">
          <KButton variant="outline" className="w-[110px] px-0" onClick={onCancel} disabled={busy}>
            Batal
          </KButton>
          <KButton className="flex-1" disabled={!valid || busy} onClick={() => onSubmit(digits)}>
            {busy ? <Spinner /> : <>Mulai Cetak <ArrowRight className="h-5 w-5" /></>}
          </KButton>
        </div>
      </div>

      <div className="grid w-[530px] grid-cols-3 gap-4">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'del'].map((k) => (
          <button
            key={k}
            onClick={() => press(k)}
            className={`flex h-[88px] items-center justify-center rounded-2xl border text-[22px] font-semibold shadow-[0_14px_28px_-18px_rgba(19,20,28,.35)] transition active:scale-95 ${
              k === 'C' ? 'border-brand-200 bg-[#fdecf2] active:bg-brand-100' : 'border-line bg-white active:bg-sky-50'
            }`}
            aria-label={k === 'del' ? 'Hapus' : k}
          >
            {k === 'del' ? <Delete className="h-7 w-7" /> : k}
          </button>
        ))}
      </div>
    </div>
  );
}
