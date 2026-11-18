import { config } from '../config.js';
import { all, getSetting } from '../db.js';
import type { PromoRow, TariffSettings } from '../types.js';

export const DEFAULT_TARIFF: TariffSettings = {
  bw: { price: 500, active: true, description: 'Cetak hitam-putih, 1 sisi' },
  color: { price: 1500, active: true, description: 'Cetak berwarna, 1 sisi' },
  serviceFee: 1000,
  minTransaction: 2000,
  rounding: 500,
  appliesTo: 'all',
  effectiveFrom: null,
};

/** Tarif aktif. Bila ada tarif terjadwal yang sudah mulai berlaku, tarif tersebut dipakai. */
export async function getTariff(kioskId?: number): Promise<TariffSettings> {
  const current = await getSetting<TariffSettings>('tariff', DEFAULT_TARIFF);
  const scheduled = await getSetting<TariffSettings | null>('tariff_scheduled', null);
  let t = current;
  if (scheduled?.effectiveFrom && new Date(scheduled.effectiveFrom) <= new Date()) t = scheduled;
  if (kioskId !== undefined && t !== current && t.appliesTo !== 'all' && !t.appliesTo.includes(kioskId)) return current;
  return t;
}

/** Waktu lokal kiosk (TIMEZONE) agar promo jam tertentu tidak bergeser bila server di zona lain. */
function localParts(at: Date) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}`, dow };
}

export function promoIsActive(p: PromoRow, at = new Date()): boolean {
  if (!p.enabled) return false;
  const { date, hm, dow } = localParts(at);
  if (p.start_date && date < p.start_date) return false;
  if (p.end_date && date > p.end_date) return false;
  const days = p.days.split(',').filter(Boolean).map(Number);
  if (days.length && !days.includes(dow)) return false;
  if (p.start_time && hm < p.start_time) return false;
  if (p.end_time && hm >= p.end_time) return false;
  return true;
}

export function promoStatus(p: PromoRow, at = new Date()): 'Aktif' | 'Terjadwal' | 'Berakhir' | 'Nonaktif' {
  if (!p.enabled) return 'Nonaktif';
  const { date } = localParts(at);
  if (p.end_date && date > p.end_date) return 'Berakhir';
  if (p.start_date && date < p.start_date) return 'Terjadwal';
  return promoIsActive(p, at) ? 'Aktif' : 'Terjadwal';
}

export interface Quote {
  bwPages: number;
  colorPages: number;
  priceBw: number;
  priceColor: number;
  bwAmount: number;
  colorAmount: number;
  subtotal: number;
  discount: number;
  promoName: string | null;
  serviceFee: number;
  total: number;
}

function promoDiscount(p: PromoRow, bwPages: number, colorPages: number, t: TariffSettings): number {
  const per = (price: number) => (p.discount_type === 'percent' ? (price * p.discount_value) / 100 : Math.min(price, p.discount_value));
  let d = 0;
  if (p.applies_to === 'bw' || p.applies_to === 'all') d += per(t.bw.price) * bwPages;
  if (p.applies_to === 'color' || p.applies_to === 'all') d += per(t.color.price) * colorPages;
  return Math.round(d);
}

const roundTo = (n: number, step: number) => (step > 0 ? Math.round(n / step) * step : n);

export async function calculateQuote(
  bwPages: number,
  colorPages: number,
  opts: { tariff?: TariffSettings; at?: Date; kioskId?: number; withPromos?: boolean } = {},
): Promise<Quote> {
  const t = opts.tariff ?? (await getTariff(opts.kioskId));
  const bwAmount = bwPages * t.bw.price;
  const colorAmount = colorPages * t.color.price;
  const subtotal = bwAmount + colorAmount;

  let discount = 0;
  let promoName: string | null = null;
  if (opts.withPromos !== false && subtotal > 0) {
    const promos = (await all<PromoRow>('SELECT * FROM promos WHERE enabled = 1')).filter((p) => promoIsActive(p, opts.at));
    for (const p of promos) {
      const d = promoDiscount(p, bwPages, colorPages, t);
      if (d > discount) {
        discount = d;
        promoName = p.name;
      }
    }
  }
  discount = Math.min(discount, subtotal);

  let total = 0;
  if (bwPages + colorPages > 0) {
    total = subtotal - discount + t.serviceFee;
    total = Math.max(total, t.minTransaction);
    total = roundTo(total, t.rounding);
    if (total < t.minTransaction) total += t.rounding;
  }

  return {
    bwPages,
    colorPages,
    priceBw: t.bw.price,
    priceColor: t.color.price,
    bwAmount,
    colorAmount,
    subtotal,
    discount,
    promoName,
    serviceFee: bwPages + colorPages > 0 ? t.serviceFee : 0,
    total,
  };
}
