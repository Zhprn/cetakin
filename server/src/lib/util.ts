import crypto from 'node:crypto';
import { one } from '../db.js';

/** Normalisasi nomor HP Indonesia ke format 08xxxxxxxxxx. */
export function normalizePhone(input: string): string | null {
  let d = input.replace(/\D/g, '');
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

/** 081234564471 -> 0812 3456 4471 */
export function formatPhone(phone: string): string {
  return phone.replace(/^(\d{4})(\d{4})(\d+)$/, '$1 $2 $3');
}

export function toWhatsAppNumber(phone: string): string {
  return phone.startsWith('0') ? '62' + phone.slice(1) : phone;
}

export function rupiah(n: number): string {
  return 'Rp ' + Math.round(n).toLocaleString('id-ID');
}

export function randomToken(bytes = 16): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function uuid(): string {
  return crypto.randomUUID();
}

/** Order ID berurutan: PR-0001, PR-0002, ... */
export function nextOrderId(): string {
  const row = one<{ n: number | null }>(
    "SELECT MAX(CAST(SUBSTR(id, 4) AS INTEGER)) AS n FROM orders WHERE id LIKE 'PR-%'",
  );
  const n = (row?.n ?? 0) + 1;
  return `PR-${String(n).padStart(4, '0')}`;
}

export function newPrintJobId(): string {
  return `JOB-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

/** Inisial nama file untuk label halaman: Laporan_Q3.pdf -> LQ */
export function shortCode(name: string, taken: string[]): string {
  const base = name.replace(/\.[^.]+$/, '');
  const words = base.split(/[\s_\-.]+/).filter(Boolean);
  let code =
    words.length >= 2
      ? (words[0][0] + words[1][0]).toUpperCase()
      : base.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'DK';
  let i = 2;
  const orig = code;
  while (taken.includes(code)) code = orig[0] + String(i++);
  return code;
}

export function addSeconds(date: Date, s: number): Date {
  return new Date(date.getTime() + s * 1000);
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
