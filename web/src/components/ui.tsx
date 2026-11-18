import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import type { OrderStatus } from '../types';

// ------------------------------------------------------------------ Button
type BtnVariant = 'primary' | 'outline' | 'ghost' | 'danger' | 'subtle';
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
    subtle: 'bg-brand-50 text-brand-700 hover:bg-brand-100',
  };
  const s = size === 'sm' ? 'h-8 px-3 text-[13px] rounded-lg' : 'h-10 px-4 text-sm rounded-xl';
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
        <h1 className="text-[22px] font-extrabold tracking-tight">{title}</h1>
        {sub && <p className="mt-1.5 text-sm text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint, hintTone = 'muted', icon }: { label: string; value: ReactNode; hint?: ReactNode; hintTone?: 'up' | 'down' | 'muted'; icon?: ReactNode }) {
  const tone = hintTone === 'up' ? 'text-emerald-700' : hintTone === 'down' ? 'text-red-600' : 'text-muted';
  return (
    <Card className={`flex items-center gap-4 ${icon ? 'px-4 py-6' : 'px-6 py-5'}`}>
      {icon && <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#ebe8f7] text-sky-600">{icon}</span>}
      <div className="min-w-0">
        <p className="text-[14px] text-ink">{label}</p>
        <p className="mt-1 text-[20px] font-bold tracking-tight">{value}</p>
        {hint && (
          <p className={`mt-1 flex items-center gap-1.5 text-[13px] ${tone}`}>
            {hintTone !== 'muted' && <span className="text-[10px]">{hintTone === 'up' ? '▲' : '▼'}</span>}
            {hint}
          </p>
        )}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ Badge
// Badge bergaris tipis (sesuai desain: "Lunas · tercetak", "Menunggu bayar", "Nonaktif")
const BADGE_TONE = {
  slate: 'border-slate-300 bg-slate-50 text-slate-500',
  green: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  amber: 'border-sun-400 bg-sun-50 text-sun-700',
  red: 'border-brand-300 bg-brand-50 text-magenta',
  blue: 'border-sky-300 bg-sky-50 text-sky-700',
  violet: 'border-teal-300 bg-teal-50 text-teal-700',
} as const;
const STATUS_TONE: Record<OrderStatus, keyof typeof BADGE_TONE> = {
  printed: 'green',
  printing: 'blue',
  paid: 'blue',
  pending_payment: 'amber',
  print_paused: 'amber',
  print_failed: 'red',
  expired: 'slate',
  cancelled: 'slate',
};
export function Badge({ tone = 'slate', children }: { tone?: keyof typeof BADGE_TONE; children: ReactNode }) {
  return <span className={`inline-flex whitespace-nowrap rounded-[3px] border px-1 py-px text-[12px] ${BADGE_TONE[tone]}`}>{children}</span>;
}
export function StatusBadge({ status, label }: { status: OrderStatus; label: string }) {
  return <Badge tone={STATUS_TONE[status]}>{label}</Badge>;
}

// ------------------------------------------------------------------ Form
export function Field({ label, children, hint, className = '' }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-2 block text-[14px] text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}
export function Input({ className = '', ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`h-10 w-full rounded-lg border border-[#dce6f1] bg-[#eef5fc] px-3 text-sm outline-none transition placeholder:text-[#a4a6b0] focus:border-sky-400 focus:bg-white focus:ring-4 focus:ring-sky-100 disabled:opacity-60 ${className}`}
      {...rest}
    />
  );
}
export function Select({ className = '', children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`h-10 w-full rounded-lg border border-[#dce6f1] bg-[#eef5fc] px-3 text-sm outline-none focus:border-sky-400 focus:bg-white focus:ring-4 focus:ring-sky-100 ${className}`}
      {...rest}
    >
      {children}
    </select>
  );
}
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="inline-flex items-center gap-2 text-sm font-semibold" role="switch" aria-checked={checked}>
      <span className={`relative h-6 w-11 rounded-full transition ${checked ? 'bg-sky-600' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'left-[22px]' : 'left-0.5'}`} />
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
          className={`h-8 rounded-lg px-4 text-[13px] font-semibold transition ${value === o.value ? 'bg-sky-600 text-white' : 'text-[#5b5e6a] hover:text-ink'}`}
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
      <table className="w-full min-w-[760px] text-left text-[15px] [&_td]:whitespace-nowrap [&_td]:px-3 [&_td]:py-4">
        <thead>
          <tr className="bg-blush text-[15px] text-ink">
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-3 py-3 font-medium first:rounded-tl-lg last:rounded-tr-lg">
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
    <div className="flex flex-wrap items-center justify-between gap-3 px-0 py-4 text-[15px] text-[#5b5e6a]">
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
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#13141c]/50 p-4" onMouseDown={onClose}>
      <div
        className="scrollbar-thin max-h-[92vh] w-full overflow-y-auto rounded-2xl bg-[#f3f8fd] p-6 shadow-2xl"
        style={{ maxWidth: width }}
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

export function Meter({ value, tone }: { value: number; tone?: 'auto' | 'brand' }) {
  const color = tone === 'brand' ? 'bg-brand-500' : value <= 20 ? 'bg-red-500' : value <= 40 ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}
