import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { one, run } from '../db.js';
import type { KioskRow, SessionRow } from '../types.js';
import { HttpError, randomToken, safeEqual } from './util.js';

// ------------------------------------------------------------------ Kunci perangkat kiosk
/**
 * Setiap layar kiosk punya kunci perangkat rahasia (dibuat admin di menu Pengaturan).
 * Hanya HMAC-nya yang disimpan di database, jadi bocornya database tidak membocorkan kunci.
 */
export function hashKioskKey(key: string) {
  return crypto.createHmac('sha256', config.kioskKeyPepper).update(key).digest('hex');
}

export function newKioskKey() {
  return `ck_${randomToken(32)}`;
}

export function verifyKioskKey(kiosk: Pick<KioskRow, 'device_key_hash'>, key: string | undefined): boolean {
  if (!key || !kiosk.device_key_hash || key.length > 200) return false;
  return safeEqual(hashKioskKey(key), kiosk.device_key_hash);
}

export function kioskKeyFrom(req: Request): string | undefined {
  const h = req.headers['x-kiosk-key'];
  return typeof h === 'string' ? h : undefined;
}

declare module 'express-serve-static-core' {
  interface Request {
    kiosk?: KioskRow;
  }
}

/** Endpoint layar kiosk: wajib header X-Kiosk-Key yang cocok dengan kiosk di URL (:code) */
export async function requireKiosk(req: Request, _res: Response, next: NextFunction) {
  try {
    const k = await one<KioskRow>('SELECT * FROM kiosks WHERE code = ?', String(req.params.code ?? ''));
    if (!k || !verifyKioskKey(k, kioskKeyFrom(req))) throw new HttpError(401, 'Perangkat kiosk belum terdaftar', 'KIOSK_UNAUTHORIZED');
    req.kiosk = k;
    next();
  } catch (e) {
    next(e);
  }
}

/** Endpoint sesi dari layar kiosk: sesi harus milik kiosk pemegang kunci. */
export async function kioskOwnsSession(req: Request, sessionId: string): Promise<SessionRow> {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new HttpError(404, 'Sesi tidak ditemukan');
  const s = await one<SessionRow & { device_key_hash: string | null }>(
    'SELECT s.*, k.device_key_hash FROM sessions s JOIN kiosks k ON k.id = s.kiosk_id WHERE s.id = ?',
    sessionId,
  );
  if (!s || !verifyKioskKey(s, kioskKeyFrom(req))) throw new HttpError(404, 'Sesi tidak ditemukan');
  return s;
}

// ------------------------------------------------------------------ Audit log
export async function audit(req: Request, action: string, target?: string, detail?: unknown) {
  await run(
    'INSERT INTO audit_log(admin_id, admin_email, action, target, detail, ip) VALUES (?, ?, ?, ?, ?::jsonb, ?)',
    req.user?.id ?? null,
    req.user?.email ?? null,
    action,
    target ?? null,
    detail === undefined ? null : JSON.stringify(detail),
    req.ip ?? null,
  ).catch((e) => console.error('[audit]', e.message));
}

// ------------------------------------------------------------------ CSRF
/**
 * Cookie admin bersifat SameSite=Strict, ditambah syarat header kustom pada request yang mengubah data.
 * Form/gambar dari situs lain tidak bisa mengirim header ini tanpa lolos CORS.
 */
export function requireCsrfHeader(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers['x-requested-with'] !== 'cetakin') return next(new HttpError(403, 'Permintaan ditolak', 'CSRF'));
  next();
}
