import type { Request } from 'express';
import { config } from '../../config.js';
import { scopedKioskId } from '../../middleware/auth.js';

export const PAID_STATUSES = ['paid', 'printing', 'printed', 'print_paused', 'print_failed'] as const;
export const PAID_IN = `('${PAID_STATUSES.join("','")}')`;
export const isPaidStatus = (s: string) => (PAID_STATUSES as readonly string[]).includes(s);

/** Tanggal hari ini (YYYY-MM-DD) di zona waktu kiosk */
export function localDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** Fragmen SQL: awal hari lokal (timestamptz). Parameter: [tanggal, zona]. */
export const START_OF_DAY = '((?::date)::timestamp AT TIME ZONE ?)';
/** Fragmen SQL: awal hari berikutnya (batas eksklusif). */
export const END_OF_DAY = '(((?::date) + 1)::timestamp AT TIME ZONE ?)';
export const tz = () => config.timezone;

export interface TxFilter {
  where: string;
  params: (string | number)[];
}

/** Filter transaksi bersama untuk daftar, statistik, dan export. Semua nilai lewat parameter (anti SQL injection). */
export function buildTxFilter(req: Request, opts: { ignoreStatus?: boolean } = {}): TxFilter {
  const q = req.query;
  const where: string[] = [];
  const params: (string | number)[] = [];
  const s = (k: string) => (typeof q[k] === 'string' && q[k] !== '' ? (q[k] as string).slice(0, 100) : undefined);

  const scope = scopedKioskId(req);
  if (scope !== null) {
    where.push('o.kiosk_id = ?');
    params.push(scope);
  }
  const search = s('q');
  if (search) {
    const digits = search.replace(/\D/g, '');
    const conds = ['o.id ILIKE ?', 'o.file_names ILIKE ?'];
    const esc = (v: string) => v.replace(/[\\%_]/g, (m) => '\\' + m);
    params.push(`%${esc(search.replace(/^#/, ''))}%`, `%${esc(search)}%`);
    if (digits.length >= 3) {
      conds.push('o.phone LIKE ?');
      params.push(`%${digits.replace(/^62/, '0')}%`);
    }
    where.push(`(${conds.join(' OR ')})`);
  }
  if (isDate(s('from'))) {
    where.push(`o.created_at >= ${START_OF_DAY}`);
    params.push(s('from')!, tz());
  }
  if (isDate(s('to'))) {
    where.push(`o.created_at < ${END_OF_DAY}`);
    params.push(s('to')!, tz());
  }
  if (s('kiosk') && s('kiosk') !== 'all' && Number.isInteger(Number(s('kiosk')))) {
    where.push('o.kiosk_id = ?');
    params.push(Number(s('kiosk')));
  }
  if (!opts.ignoreStatus && s('status') && s('status') !== 'all') {
    const st = s('status')!;
    if (st === 'paid_all') where.push(`o.status IN ${PAID_IN}`);
    else {
      where.push('o.status = ?');
      params.push(st);
    }
  }
  const type = s('type');
  if (type === 'bw') where.push('o.color_pages = 0 AND o.bw_pages > 0');
  if (type === 'color') where.push('o.bw_pages = 0 AND o.color_pages > 0');
  if (type === 'mixed') where.push('o.bw_pages > 0 AND o.color_pages > 0');
  if (s('method') && s('method') !== 'all') {
    where.push('(o.payment_channel = ? OR o.payment_method = ?)');
    params.push(s('method')!, s('method')!);
  }
  if (s('phone')) {
    where.push('o.phone = ?');
    params.push(s('phone')!);
  }
  return { where: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}
