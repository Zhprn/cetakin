import type { Request } from 'express';

export const PAID_STATUSES = ['paid', 'printing', 'printed', 'print_paused', 'print_failed'] as const;
export const PAID_IN = `('${PAID_STATUSES.join("','")}')`;

const pad = (n: number) => String(n).padStart(2, '0');
export const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** YYYY-MM-DD (waktu lokal) → batas ISO UTC */
export function dayStart(date: string): string {
  return new Date(`${date}T00:00:00`).toISOString();
}
export function dayEnd(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + 1);
  return d.toISOString();
}

export interface TxFilter {
  where: string;
  params: (string | number)[];
}

/** Filter transaksi bersama untuk daftar, statistik, dan export. */
export function buildTxFilter(q: Request['query'], opts: { ignoreStatus?: boolean } = {}): TxFilter {
  const where: string[] = [];
  const params: (string | number)[] = [];
  const s = (k: string) => (typeof q[k] === 'string' && q[k] !== '' ? (q[k] as string) : undefined);

  const search = s('q');
  if (search) {
    const digits = search.replace(/\D/g, '');
    const conds = ['o.id LIKE ?', 'o.file_names LIKE ?'];
    params.push(`%${search.replace(/^#/, '').toUpperCase()}%`, `%${search}%`);
    if (digits.length >= 3) {
      conds.push('o.phone LIKE ?');
      params.push(`%${digits.replace(/^62/, '0')}%`);
    }
    where.push(`(${conds.join(' OR ')})`);
  }
  if (s('from')) {
    where.push('o.created_at >= ?');
    params.push(dayStart(s('from')!));
  }
  if (s('to')) {
    where.push('o.created_at < ?');
    params.push(dayEnd(s('to')!));
  }
  if (s('kiosk') && s('kiosk') !== 'all') {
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
