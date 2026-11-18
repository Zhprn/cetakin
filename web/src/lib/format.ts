import { useEffect, useState } from 'react';

export const rupiah = (n: number) => 'Rp ' + Math.round(n).toLocaleString('id-ID');
export const num = (n: number) => Math.round(n).toLocaleString('id-ID');

export function fileSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

/** Selasa, 10 Nov 2026 */
export const longDate = (d: Date | string = new Date()) =>
  new Date(d).toLocaleDateString('id-ID', { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric' }).replace('.', '');

/** 10 Nov 2026 */
export const shortDate = (d: Date | string) =>
  new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }).replace('.', '');

/** 20:41 */
export const time = (d: Date | string) => new Date(d).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':');

/** 10 Nov 20:41 */
export const dateTime = (d: Date | string) =>
  `${new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }).replace('.', '')} ${time(d)}`;

/** "Hari ini" / "Kemarin" / 15 Okt 2026 */
export function relativeDay(d: string) {
  const date = new Date(d);
  const today = new Date();
  const diff = Math.floor((new Date(today.toDateString()).getTime() - new Date(date.toDateString()).getTime()) / 86400000);
  if (diff === 0) return 'Hari ini';
  if (diff === 1) return 'Kemarin';
  return shortDate(d);
}

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 081234564471 → 0812-3456-4471 (nomor lengkap untuk admin) */
export const formatPhone = (p: string) => (/^\d{9,}$/.test(p) ? p.replace(/^(\d{4})(\d{4})(\d+)$/, '$1-$2-$3') : p);

/** 0812 3456 4471 */
export const groupPhone = (digits: string) => digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim();

/** Hitung mundur ke waktu tertentu → { seconds, label "04:32" } */
export function useCountdown(until: string | null | undefined) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const seconds = until ? Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000)) : 0;
  const label = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  return { seconds, label };
}
