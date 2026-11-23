import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import type { OrderStatus } from '../types';

// ------------------------------------------------------------------ Button
type BtnVariant = 'primary' | 'outline' | 'ghost' | 'danger' | 'destructive' | 'subtle';
export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' }) {
  const v: Record<BtnVariant, string> = {
    primary: 'bg-brand-600 text-white hover:bg-brand-700 disabled:bg-slate-300',
    outline: 'border border-line bg-white text-ink hover:bg-slate-50 disabled:text-slate-400',
    ghost: 'text-brand-700 hover:bg-brand-50',
    danger: 'border border-red-200 bg-white text-red-600 hover:bg-red-50',
    destructive: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-slate-300',
    subtle: 'bg-brand-50 text-brand-700 hover:bg-brand-100',
  };
  const s = size === 'sm' ? 'h-8 px-3 text-[0.8125rem] rounded-lg' : 'h-10 px-4 text-sm rounded-xl';
  return (
    <button className={`inline-flex shrink-0 items-center justify-center gap-2 font-semibold transition disabled:cursor-not-allowed ${s} ${v[variant]} ${className}`} {...rest}>
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ Card
export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-2xl border border-line bg-white ${className}`}>{children}</div>;
}

export function SectionTitle({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[1.375rem] font-extrabold tracking-tight">{title}</h1>
        {sub && <p className="mt-1.5 text-sm text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint, hintTone = 'muted', icon }: { label: string; value: ReactNode; hint?: ReactNode; hintTone?: 'up' | 'down' | 'muted'; icon?: ReactNode }) {
  const tone = hintTone === 'up' ? 'text-emerald-600' : hintTone === 'down' ? 'text-red-600' : 'text-muted';
  return (
    <Card className="px-6 py-5">
      <div className="flex items-start justify-between">
        <p className="text-[0.8125rem] font-medium text-muted">{label}</p>
        {icon && <span className="text-brand-500">{icon}</span>}
      </div>
      <p className="mt-2 text-[1.5rem] font-extrabold tracking-tight">{value}</p>
      {hint && <p className={`mt-1 text-xs font-medium ${tone}`}>{hint}</p>}
    </Card>
  );
}

// ------------------------------------------------------------------ Badge
const STATUS_TONE: Record<OrderStatus, string> = {
  printed: 'bg-emerald-50 text-emerald-700',
  printing: 'bg-brand-50 text-brand-700',
  paid: 'bg-brand-50 text-brand-700',
  pending_payment: 'bg-amber-50 text-amber-700',
  print_paused: 'bg-orange-50 text-orange-700',
  print_failed: 'bg-red-50 text-red-700',
  expired: 'bg-slate-100 text-slate-500',
  cancelled: 'bg-slate-100 text-slate-500',
};
export function StatusBadge({ status, label }: { status: OrderStatus; label: string }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_TONE[status]}`}>{label}</span>;
}
export function Badge({ tone = 'slate', children }: { tone?: 'slate' | 'green' | 'amber' | 'red' | 'blue' | 'violet'; children: ReactNode }) {
  const t = {
    slate: 'bg-slate-100 text-slate-600',
    green: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-700',
    red: 'bg-red-50 text-red-700',
    blue: 'bg-brand-50 text-brand-700',
    violet: 'bg-violet-50 text-violet-700',
  }[tone];
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${t}`}>{children}</span>;
}

// ------------------------------------------------------------------ Form
export function Field({ label, children, hint, className = '' }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-[0.8125rem] font-semibold text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}
export function Input({ className = '', ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`h-10 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-brand-400 focus:ring-4 focus:ring-brand-100 disabled:bg-slate-50 ${className}`}
      {...rest}
    />
  );
}
export function Select({ className = '', children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`h-10 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100 ${className}`}
      {...rest}
    >
      {children}
    </select>
  );
}
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="inline-flex items-center gap-2 text-sm font-semibold" role="switch" aria-checked={checked}>
      <span className={`relative h-6 w-11 rounded-full transition ${checked ? 'bg-brand-600' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'left-[1.375rem]' : 'left-0.5'}`} />
      </span>
      {label}
    </button>
  );
}

// ------------------------------------------------------------------ Tabs (segmented)
export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="inline-flex rounded-xl border border-line bg-white p-1">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`h-8 rounded-lg px-4 text-[0.8125rem] font-semibold transition ${value === o.value ? 'bg-brand-600 text-white' : 'text-muted hover:text-ink'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Table
export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: boolean }) {
  return (
    <div className="scrollbar-thin overflow-x-auto">
      <table className="w-full min-w-[47.5rem] text-left text-sm [&_td]:whitespace-nowrap">
        <thead>
          <tr className="border-b border-line text-[0.75rem] font-semibold uppercase tracking-wide text-muted">
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-4 py-3">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {children}
          {empty && (
            <tr>
              <td colSpan={head.length} className="px-4 py-12 text-center text-sm text-muted">
                Tidak ada data
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);
  const last = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-muted">
      <span>
        Menampilkan {from.toLocaleString('id-ID')}–{to.toLocaleString('id-ID')} dari {total.toLocaleString('id-ID')}
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft className="h-4 w-4" /> Sebelumnya
        </Button>
        <Button variant="outline" size="sm" disabled={page >= last} onClick={() => onPage(page + 1)}>
          Berikutnya <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Modal
export function Modal({ open, onClose, title, sub, children, width = 586 }: { open: boolean; onClose: () => void; title: ReactNode; sub?: ReactNode; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      // Modal bertumpuk (mis. konfirmasi di atas detail): Esc hanya menutup yang paling atas
      const stack = document.querySelectorAll('[role="dialog"]');
      if (e.key === 'Escape' && stack[stack.length - 1] === ref.current) onClose();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div
        ref={ref}
        className="scrollbar-thin max-h-[92vh] w-full overflow-y-auto rounded-3xl bg-white p-7 shadow-2xl"
        style={{ maxWidth: `${width / 16}rem` }}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-extrabold">{title}</h2>
            {sub && <div className="mt-1 text-sm text-muted">{sub}</div>}
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-slate-100" aria-label="Tutup">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Toast
interface ToastItem {
  id: number;
  msg: string;
  tone: 'ok' | 'err';
}
const ToastCtx = createContext<(msg: string, tone?: 'ok' | 'err') => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((msg: string, tone: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, msg, tone }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-6 right-6 z-[60] space-y-2">
        {items.map((t) => (
          <div key={t.id} className={`rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-lg ${t.tone === 'ok' ? 'bg-ink' : 'bg-red-600'}`}>
            {t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ------------------------------------------------------------------ Dialog (pengganti confirm()/prompt() bawaan browser)
interface DialogOpts {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  /** Tombol konfirmasi merah untuk aksi yang merusak / tidak bisa dibatalkan */
  danger?: boolean;
  /** Diisi = dialog meminta input (pengganti prompt()) */
  input?: {
    label: string;
    type?: 'text' | 'number';
    placeholder?: string;
    maxLength?: number;
    /** Teks bantuan di bawah input, bisa berubah mengikuti isian */
    hint?: (value: string) => ReactNode;
    /** Pesan error, atau null bila valid */
    validate?: (value: string) => string | null;
  };
}
const DialogCtx = createContext<(o: DialogOpts) => Promise<string | null>>(async () => null);

/** `await confirm({...})` → true/false, `await prompt({...})` → teks atau null bila dibatalkan. */
export function useDialog() {
  const ask = useContext(DialogCtx);
  return { confirm: (o: Omit<DialogOpts, 'input'>) => ask(o).then((v) => v !== null), prompt: (o: DialogOpts & { input: NonNullable<DialogOpts['input']> }) => ask(o) };
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ opts: DialogOpts; resolve: (v: string | null) => void } | null>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const ask = useCallback(
    (opts: DialogOpts) =>
      new Promise<string | null>((resolve) => {
        setValue('');
        setError(null);
        setState({ opts, resolve });
      }),
    [],
  );
  const close = (v: string | null) => {
    state?.resolve(v);
    setState(null);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input = state?.opts.input;
    const v = value.trim();
    const err = input ? (input.validate?.(v) ?? (v ? null : 'Wajib diisi')) : null;
    if (err) return setError(err);
    close(input ? v : '');
  };
  const o = state?.opts;
  return (
    <DialogCtx.Provider value={ask}>
      {children}
      {o && (
        <Modal open onClose={() => close(null)} title={o.title} sub={o.message} width={460}>
          <form onSubmit={submit} className="space-y-6">
            {o.input && (
              <Field label={o.input.label} hint={error ? <span className="font-semibold text-red-600">{error}</span> : o.input.hint?.(value)}>
                <Input
                  autoFocus
                  type={o.input.type ?? 'text'}
                  inputMode={o.input.type === 'number' ? 'numeric' : undefined}
                  maxLength={o.input.maxLength}
                  placeholder={o.input.placeholder}
                  value={value}
                  aria-invalid={!!error}
                  className={error ? 'border-red-400 focus:border-red-400 focus:ring-red-100' : ''}
                  onChange={(e) => {
                    setValue(e.target.value);
                    setError(null);
                  }}
                />
              </Field>
            )}
            <div className="flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={() => close(null)}>
                Batal
              </Button>
              <Button type="submit" variant={o.danger ? 'destructive' : 'primary'} autoFocus={!o.input}>
                {o.confirmLabel ?? 'Lanjutkan'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </DialogCtx.Provider>
  );
}

export function Meter({ value, tone }: { value: number; tone?: 'auto' | 'brand' }) {
  const color = tone === 'brand' ? 'bg-brand-500' : value <= 20 ? 'bg-red-500' : value <= 40 ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}
