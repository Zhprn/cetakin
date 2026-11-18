/**
 * Klien API.
 * - Admin: sesi login di cookie httpOnly (tidak bisa dibaca JavaScript) + header anti-CSRF.
 * - Kiosk: kunci perangkat di header X-Kiosk-Key (disimpan di browser kiosk saat pemasangan).
 * Tidak ada rahasia server di frontend — semua rahasia ada di server/.env.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

// ------------------------------------------------------------------ kunci perangkat kiosk
const kioskStorageKey = (code: string) => `cetakin.kiosk.${code}`;
let activeKiosk: { code: string; key: string } | null = null;

export const kioskKey = {
  get(code: string): string | null {
    try {
      return localStorage.getItem(kioskStorageKey(code));
    } catch {
      return null;
    }
  },
  set(code: string, key: string | null) {
    try {
      if (key) localStorage.setItem(kioskStorageKey(code), key);
      else localStorage.removeItem(kioskStorageKey(code));
    } catch {
      /* storage tidak tersedia */
    }
    activeKiosk = key ? { code, key } : null;
  },
  use(code: string) {
    const key = kioskKey.get(code);
    activeKiosk = key ? { code, key } : null;
    return key;
  },
  get active() {
    return activeKiosk;
  },
};

/** ID sesi yang sedang berjalan di layar kiosk — dipakai server untuk membatasi akses order & pratinjau */
export const kioskSession = { id: null as string | null };

type Query = Record<string, string | number | boolean | undefined | null>;

export function qs(q?: Query): string {
  if (!q) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

function headersFor(path: string, json: boolean): Record<string, string> {
  const h: Record<string, string> = { 'X-Requested-With': 'cetakin' };
  if (json) h['Content-Type'] = 'application/json';
  if (activeKiosk && !path.startsWith('/admin')) h['X-Kiosk-Key'] = activeKiosk.key;
  if (kioskSession.id && !path.startsWith('/admin')) h['X-Session-Id'] = kioskSession.id;
  return h;
}

/** Dipanggil saat sesi admin berakhir (401) */
let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);

async function request<T>(method: string, path: string, body?: unknown, query?: Query): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(`/api${path}${qs(query)}`, {
    method,
    credentials: 'same-origin',
    headers: headersFor(path, body !== undefined && !isForm),
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path.startsWith('/admin') && !path.startsWith('/admin/auth/login')) onUnauthorized?.();
    throw new ApiError(res.status, (data as { error?: string }).error ?? 'Terjadi kesalahan', (data as { code?: string }).code);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, query?: Query) => request<T>('GET', path, undefined, query),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body ?? {}),
  del: <T>(path: string) => request<T>('DELETE', path),
};

/** Unduh file (Excel/PDF) dari endpoint admin (cookie dikirim otomatis). */
export async function download(path: string, query: Query, filename: string) {
  const res = await fetch(`/api${path}${qs(query)}`, { credentials: 'same-origin', headers: { 'X-Requested-With': 'cetakin' } });
  if (!res.ok) throw new ApiError(res.status, 'Gagal mengunduh file');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Ambil file pratinjau dokumen sebagai blob (butuh header kunci kiosk). */
export async function fetchPreview(docId: string): Promise<Blob> {
  const res = await fetch(`/api/documents/${docId}/preview`, { headers: headersFor('/documents', false) });
  if (!res.ok) throw new ApiError(res.status, 'Pratinjau tidak tersedia');
  return res.blob();
}

/** Upload dengan progress (fetch belum mendukung progress upload). */
export function uploadWithProgress<T>(path: string, file: File, onProgress: (pct: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api${path}`);
    xhr.setRequestHeader('X-Requested-With', 'cetakin');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let data: unknown = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* bukan JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else reject(new ApiError(xhr.status, (data as { error?: string }).error ?? 'Upload gagal'));
    };
    xhr.onerror = () => reject(new ApiError(0, 'Koneksi terputus. Coba lagi.'));
    const fd = new FormData();
    fd.append('file', file);
    xhr.send(fd);
  });
}
