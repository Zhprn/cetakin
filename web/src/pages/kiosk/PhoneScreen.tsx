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
    <div className="absolute left-[70px] top-[240px] flex h-[400px] w-[1300px] justify-between">
      <div className="flex w-[642px] flex-col">
        <h2 className="text-[44px] font-extrabold tracking-tight">Masukkan nomor HP</h2>
        <p className="mt-2 text-[20px] text-muted">Untuk kirim struk dan menghubungi bila ada kendala cetak.</p>
        <label className="mt-8 text-[17px] font-semibold text-muted">Nomor WhatsApp</label>
        <div
          className={`mt-2 flex h-[84px] items-center rounded-2xl border-2 px-6 text-[40px] font-bold tracking-wide ${
            error ? 'border-red-300 bg-red-50' : 'border-brand-500 bg-brand-50/40'
          }`}
        >
          {digits ? groupPhone(digits) : <span className="text-slate-300">0812 3456 4471</span>}
          <span className="ml-1 h-11 w-[3px] animate-pulse bg-brand-600" />
        </div>
        <p className={`mt-2 h-6 text-[16px] ${error ? 'text-red-600' : 'text-muted'}`}>
          {error ?? (digits && !valid ? 'Nomor diawali 08, 10–13 digit' : '')}
        </p>
        <div className="mt-auto flex gap-4">
          <KButton variant="outline" className="w-[180px]" onClick={onCancel} disabled={busy}>
            Batal
          </KButton>
          <KButton className="flex-1" disabled={!valid || busy} onClick={() => onSubmit(digits)}>
            {busy ? <Spinner /> : <>Mulai Cetak <ArrowRight className="h-6 w-6" /></>}
          </KButton>
        </div>
      </div>

      <div className="grid w-[560px] grid-cols-3 gap-4">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'del'].map((k) => (
          <button
            key={k}
            onClick={() => press(k)}
            className={`flex h-[88px] items-center justify-center rounded-2xl text-[34px] font-bold transition active:scale-95 ${
              k === 'C' ? 'bg-red-50 text-red-600 active:bg-red-100' : k === 'del' ? 'bg-slate-100 text-ink active:bg-slate-200' : 'bg-slate-100 active:bg-brand-100'
            }`}
            aria-label={k === 'del' ? 'Hapus' : k}
          >
            {k === 'del' ? <Delete className="h-9 w-9" /> : k}
          </button>
        ))}
      </div>
    </div>
  );
}
