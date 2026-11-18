import crypto from 'node:crypto';
import { one } from '../db.js';

/** Normalisasi nomor HP Indonesia ke format 08xxxxxxxxxx. */
export function normalizePhone(input: string): string | null {
  let d = String(input ?? '').replace(/\D/g, '');
  if (d.startsWith('62')) d = '0' + d.slice(2);
  if (d.startsWith('8')) d = '0' + d;
  if (!/^08\d{8,11}$/.test(d)) return null;
  return d;
}

/** 081234564471 -> 0812-xxxx-4471 */
export function maskPhone(phone: string): string {
  if (phone.length < 8) return phone;
  return `${phone.slice(0, 4)}-xxxx-${phone.slice(-4)}`;
}

export function toWhatsAppNumber(phone: string): string {
  return phone.startsWith('0') ? '62' + phone.slice(1) : phone;
}

export function rupiah(n: number): string {
  return 'Rp ' + Math.round(n).toLocaleString('id-ID');
}

/** Token acak kriptografis (base64url). 24 byte = 192 bit, tidak bisa ditebak. */
export function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function uuid(): string {
  return crypto.randomUUID();
}

/** Order ID berurutan dari sequence Postgres (aman dari race condition): PR-0001, PR-0002, ... */
export async function nextOrderId(): Promise<string> {
  const row = await one<{ n: number }>("SELECT nextval('order_seq')::int AS n");
  return `PR-${String(row!.n).padStart(4, '0')}`;
}

export function newPrintJobId(): string {
  return `JOB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

/** Inisial nama file untuk label halaman: Laporan_Q3.pdf -> LQ */
export function shortCode(name: string, taken: string[]): string {
  const base = name.replace(/\.[^.]+$/, '');
  const words = base.split(/[\s_\-.]+/).filter(Boolean);
  let code =
    words.length >= 2
      ? (words[0][0] + words[1][0]).toUpperCase()
      : base.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'DK';
  code = code.replace(/[^A-Z0-9]/g, 'X');
  let i = 2;
  const orig = code;
  while (taken.includes(code)) code = orig[0] + String(i++);
  return code;
}

/** Nama file aman untuk disimpan/ditampilkan: tanpa path, tanpa karakter kontrol, maks 120 karakter. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'dokumen';
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').trim();
  if (clean.length <= 120) return clean || 'dokumen';
  const ext = clean.match(/\.[a-z0-9]{1,5}$/i)?.[0] ?? '';
  return clean.slice(0, 120 - ext.length) + ext;
}

export function addSeconds(date: Date, s: number): Date {
  return new Date(date.getTime() + s * 1000);
}

/** Perbandingan string waktu-konstan (cegah timing attack). */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}
