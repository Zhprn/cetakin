import { ArrowRight, Ban, Check, ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { PageThumb } from '../../components/PageThumb';
import { api } from '../../lib/api';
import { rupiah } from '../../lib/format';
import type { DocumentInfo, KioskInfo, PrintMode, Quote, Session } from '../../types';
import { KButton, Spinner } from './ui';

export interface PageItem {
  docId: string;
  page: number;
  mode: PrintMode;
  /** mode terakhir sebelum di-skip, untuk dipulihkan saat diketuk lagi */
  lastMode: 'bw' | 'color';
}

type GlobalMode = 'bw' | 'color' | 'per_page';

interface Props {
  info: KioskInfo;
  session: Session;
  pages: PageItem[];
  setPages: (p: PageItem[]) => void;
  busy: boolean;
  onBack: () => void;
  onSubmit: () => void;
}

export function initialPages(docs: DocumentInfo[], prev: PageItem[], info: KioskInfo): PageItem[] {
  const def: 'bw' | 'color' = info.tariff.bw.active ? 'bw' : 'color';
  const map = new Map(prev.map((p) => [`${p.docId}:${p.page}`, p]));
  return docs.flatMap((d) =>
    Array.from({ length: d.pages }, (_, i) => map.get(`${d.id}:${i + 1}`) ?? { docId: d.id, page: i + 1, mode: def, lastMode: def }),
  );
}

/** Pilih cetak: atur B/W, warna, atau tidak dicetak per halaman. */
export function SelectScreen({ info, session, pages, setPages, busy, onBack, onSubmit }: Props) {
  const docs = session.documents;
  const docMap = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);
  const [globalMode, setGlobalMode] = useState<GlobalMode>(() => {
    const printed = pages.filter((p) => p.mode !== 'skip');
    if (printed.length && printed.every((p) => p.mode === 'bw')) return 'bw';
    if (printed.length && printed.every((p) => p.mode === 'color')) return 'color';
    return 'per_page';
  });
  const [quote, setQuote] = useState<Quote | null>(null);

  const bw = pages.filter((p) => p.mode === 'bw').length;
  const color = pages.filter((p) => p.mode === 'color').length;
  const skipped = pages.length - bw - color;

  // Hitung tagihan di server (termasuk promo, minimum, pembulatan)
  useEffect(() => {
    const t = setTimeout(() => {
      api.post<Quote>(`/kiosks/${info.kiosk.code}/quote`, { bwPages: bw, colorPages: color }).then(setQuote).catch(() => {});
    }, 120);
    return () => clearTimeout(t);
  }, [bw, color, info.kiosk.code]);

  const update = (fn: (p: PageItem) => PageItem) => setPages(pages.map(fn));

  const applyGlobal = (m: GlobalMode) => {
    setGlobalMode(m);
    if (m !== 'per_page') update((p) => (p.mode === 'skip' ? p : { ...p, mode: m, lastMode: m }));
  };
  const togglePage = (idx: number) =>
    setPages(pages.map((p, i) => (i !== idx ? p : p.mode === 'skip' ? { ...p, mode: p.lastMode } : { ...p, mode: 'skip' })));
  const setPageMode = (idx: number, m: 'bw' | 'color') => {
    setPages(pages.map((p, i) => (i === idx ? { ...p, mode: m, lastMode: m } : p)));
    if (globalMode !== 'per_page' && m !== globalMode) setGlobalMode('per_page');
  };

  const docSummary = docs.map((d) => `${d.name} (${d.shortCode}) ${d.pages} hal`).join(' · ');
  const bwOk = info.tariff.bw.active;
  const colorOk = info.tariff.color.active;

  return (
    <>
      <div className="absolute left-[70px] top-[160px] flex h-[614px] w-[858px] flex-col">
        <div className="flex items-end justify-between">
          <div>
            <h2 className="text-[32px] font-extrabold tracking-tight">{pages.length} halaman terbaca</h2>
            <p className="mt-2 max-w-[600px] truncate text-[16px] text-muted" title={docSummary}>
              {docSummary}
            </p>
            <p className="mt-3 text-[16px] text-muted">Ketuk halaman untuk batal/cetak. Ketuk B/W atau Warna di bawah tiap halaman.</p>
          </div>
        </div>
        <div className="mt-6 flex gap-3">
          <KButton variant="outline" className="h-[51px] text-[15px]" onClick={() => update((p) => ({ ...p, mode: p.mode === 'skip' ? p.lastMode : p.mode }))}>
            Pilih semua
          </KButton>
          <KButton variant="outline" className="h-[51px] text-[15px]" onClick={() => update((p) => ({ ...p, mode: 'skip' }))}>
            Batal pilih semua
          </KButton>
        </div>

        <div className="scrollbar-thin mt-6 min-h-0 flex-1 overflow-y-auto pr-2">
          <div className="grid grid-cols-6 gap-x-[18px] gap-y-[18px]">
            {pages.map((p, i) => {
              const doc = docMap.get(p.docId);
              if (!doc) return null;
              return (
                <PageCard
                  key={`${p.docId}:${p.page}`}
                  doc={doc}
                  item={p}
                  bwOk={bwOk}
                  colorOk={colorOk}
                  onToggle={() => togglePage(i)}
                  onMode={(m) => setPageMode(i, m)}
                />
              );
            })}
          </div>
        </div>
        {pages.length > 12 && (
          <p className="mt-3 flex items-center gap-1 text-[14px] text-muted">
            Geser ke bawah untuk halaman lainnya <ChevronDown className="h-4 w-4" />
          </p>
        )}
      </div>

      {/* Frame 64: panel ringkasan */}
      <aside className="absolute left-[947px] top-[160px] flex h-[614px] w-[423px] flex-col rounded-[28px] border border-line bg-white p-[17px] pt-[33px] shadow-[0_30px_60px_-34px_rgba(15,23,42,.35)]">
        <h3 className="text-[19px] font-bold">Mode cetak</h3>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <ModeButton active={globalMode === 'bw'} disabled={!bwOk} onClick={() => applyGlobal('bw')} label="Semua B/W" />
          <ModeButton active={globalMode === 'color'} disabled={!colorOk} onClick={() => applyGlobal('color')} label="Semua Warna" />
          <ModeButton active={globalMode === 'per_page'} onClick={() => applyGlobal('per_page')} label="Pilih Per Halaman" />
        </div>

        <div className="mt-4 rounded-2xl bg-slate-50 p-[17px] text-[16px]">
          <Row label="Dicetak" value={`${bw + color} dari ${pages.length} hal`} strong />
          <Row label="Tidak dicetak" value={`${skipped} hal`} />
          <div className="my-3 border-t border-dashed border-slate-300" />
          {bw > 0 && <Row label={`Hitam-putih · ${bw} × ${rupiah(info.tariff.bw.price)}`} value={rupiah(bw * info.tariff.bw.price)} />}
          {color > 0 && <Row label={`Berwarna · ${color} × ${rupiah(info.tariff.color.price)}`} value={rupiah(color * info.tariff.color.price)} />}
          {quote && quote.discount > 0 && <Row label={`Promo ${quote.promoName ?? ''}`} value={`- ${rupiah(quote.discount)}`} accent />}
          <Row label="Biaya layanan" value={rupiah(bw + color > 0 ? info.tariff.serviceFee : 0)} />
          <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3">
            <span className="font-semibold">Total</span>
            <span className="text-[28px] font-extrabold text-brand-700">{rupiah(quote?.total ?? 0)}</span>
          </div>
        </div>

        <div className="mt-auto space-y-3">
          <KButton className="w-full" disabled={bw + color === 0 || busy} onClick={onSubmit}>
            {busy ? <Spinner /> : <>Lihat Tagihan <ArrowRight className="h-6 w-6" /></>}
          </KButton>
          <KButton variant="outline" className="w-full" onClick={onBack} disabled={busy}>
            Kembali
          </KButton>
        </div>
      </aside>
    </>
  );
}

function Row({ label, value, strong, accent }: { label: string; value: string; strong?: boolean; accent?: boolean }) {
  return (
    <div className={`flex justify-between py-1 ${strong ? 'font-semibold' : ''} ${accent ? 'text-emerald-700' : ''}`}>
      <span className={strong || accent ? '' : 'text-muted'}>{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}

function ModeButton({ active, label, onClick, disabled }: { active: boolean; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex h-[84px] items-center justify-center rounded-2xl px-3 text-center text-[15px] font-bold leading-tight transition active:scale-95 disabled:opacity-40 ${
        active ? 'bg-brand-600 text-white shadow-[0_10px_20px_-10px_rgba(31,87,230,.8)]' : 'border-2 border-line bg-white text-ink'
      }`}
    >
      {label}
    </button>
  );
}

/** Komponen "Cetak File" (varian B/W, Warna, Tidak Cetak) — 128×162. */
function PageCard({
  doc,
  item,
  bwOk,
  colorOk,
  onToggle,
  onMode,
}: {
  doc: DocumentInfo;
  item: PageItem;
  bwOk: boolean;
  colorOk: boolean;
  onToggle: () => void;
  onMode: (m: 'bw' | 'color') => void;
}) {
  const skip = item.mode === 'skip';
  return (
    <div
      className={`relative flex h-[162px] w-[128px] flex-col overflow-hidden rounded-2xl border-2 bg-white transition ${
        skip ? 'border-dashed border-slate-300' : item.mode === 'color' ? 'border-magenta/60' : 'border-ink/70'
      }`}
    >
      <button onClick={onToggle} className="relative h-[116px] w-full overflow-hidden bg-slate-100 p-1.5" aria-label={`Halaman ${item.page}`}>
        <div className={`h-full w-full overflow-hidden rounded-lg ${skip ? 'opacity-30' : ''}`}>
          <PageThumb doc={doc} page={item.page} grayscale={item.mode === 'bw'} />
        </div>
        <span className="absolute left-2 top-2 rounded-md bg-ink/80 px-1.5 py-0.5 text-[11px] font-bold text-white">
          {doc.shortCode}-{item.page}
        </span>
        <span
          className={`absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full ${skip ? 'bg-slate-400 text-white' : 'bg-brand-600 text-white'}`}
        >
          {skip ? <Ban className="h-3.5 w-3.5" /> : <Check className="h-4 w-4" strokeWidth={3} />}
        </span>
        {skip && <span className="absolute inset-x-0 bottom-2 text-center text-[12px] font-bold text-slate-500">Tidak dicetak</span>}
      </button>
      <div className="flex flex-1 gap-1 p-1.5">
        <button
          disabled={!bwOk}
          onClick={() => onMode('bw')}
          className={`flex-1 rounded-lg text-[13px] font-bold disabled:opacity-30 ${item.mode === 'bw' ? 'bg-ink text-white' : 'bg-slate-100 text-muted'}`}
        >
          B/W
        </button>
        <button
          disabled={!colorOk}
          onClick={() => onMode('color')}
          className={`flex-1 rounded-lg text-[13px] font-bold disabled:opacity-30 ${
            item.mode === 'color' ? 'bg-[linear-gradient(120deg,var(--color-cyan),var(--color-magenta))] text-white' : 'bg-slate-100 text-muted'
          }`}
        >
          Warna
        </button>
      </div>
    </div>
  );
}
