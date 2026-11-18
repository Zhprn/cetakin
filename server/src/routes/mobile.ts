import fs from 'node:fs';
import type { Request } from 'express';
import multer from 'multer';
import { config } from '../config.js';
import { all, nowIso, one, run } from '../db.js';
import { processUpload, safeUnlink } from '../lib/files.js';
import { createRouter } from '../lib/router.js';
import { kioskKeyFrom, sessionIdFrom, verifyKioskKey } from '../lib/security.js';
import { addSeconds, HttpError, safeFileName, shortCode, uuid } from '../lib/util.js';
import { emitTo, rooms } from '../realtime.js';
import type { DocumentRow, KioskRow, SessionRow } from '../types.js';
import { serializeDocument, serializeSession } from './kiosk.js';

/** Endpoint HP pelanggan. Akses hanya dengan token sesi rahasia (192 bit) dari QR di layar kiosk. */
export const mobileRouter = createRouter();

const upload = multer({
  storage: multer.diskStorage({
    destination: config.uploadDir,
    // Nama file di disk selalu UUID acak tanpa ekstensi dari klien → tidak bisa path traversal / dieksekusi
    filename: (_req, _file, cb) => cb(null, `${uuid()}.bin`),
  }),
  limits: { fileSize: config.maxFileSize, files: 1, fields: 5, parts: 6 },
});

const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;

async function sessionByToken(token: string) {
  if (!TOKEN_RE.test(token)) throw new HttpError(404, 'QR tidak valid. Scan ulang QR di layar kiosk.');
  const s = await one<SessionRow>('SELECT * FROM sessions WHERE token = ?', token);
  if (!s) throw new HttpError(404, 'QR tidak valid. Scan ulang QR di layar kiosk.');
  return s;
}

async function activeSessionByToken(token: string) {
  const s = await sessionByToken(token);
  if (!['waiting_upload', 'uploaded'].includes(s.status) || new Date(s.expires_at) < new Date()) {
    if (s.status === 'ordered') throw new HttpError(400, 'Tagihan sudah dibuat. Tekan "Kembali" di kiosk untuk menambah dokumen.');
    throw new HttpError(410, 'Sesi sudah berakhir. Scan ulang QR di layar kiosk.', 'SESSION_ENDED');
  }
  return s;
}

/** Halaman HP setelah scan QR */
mobileRouter.get('/upload/:token', async (req, res) => {
  res.json(await serializeSession(await sessionByToken(req.params.token)));
});

/** Upload file dari HP (validasi format & keamanan, hitung halaman) */
mobileRouter.post('/upload/:token/files', async (req, res) => {
  const s = await activeSessionByToken(req.params.token); // cek sesi SEBELUM menerima file
  const docs = await all<DocumentRow>('SELECT * FROM documents WHERE session_id = ? AND deleted = 0', s.id);
  if (docs.length >= config.maxDocsPerSession) throw new HttpError(400, `Maksimal ${config.maxDocsPerSession} dokumen per sesi.`);

  await new Promise<void>((resolve, reject) =>
    upload.single('file')(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE')
        return reject(new HttpError(413, `Ukuran file melebihi ${config.maxFileSize / 1024 / 1024} MB.`));
      if (err) return reject(new HttpError(400, 'Upload tidak valid.'));
      resolve();
    }),
  );
  const file = req.file;
  if (!file) throw new HttpError(400, 'Tidak ada file yang dipilih.');
  // multer membaca nama dalam latin1 — kembalikan ke UTF-8, lalu bersihkan
  const originalName = safeFileName(Buffer.from(file.originalname, 'latin1').toString('utf8'));
  try {
    const processed = await processUpload(file.path, originalName, file.size);
    const pagesSoFar = docs.reduce((a, d) => a + d.pages, 0);
    if (pagesSoFar + processed.pages > config.maxPagesPerSession)
      throw new HttpError(400, `Total halaman melebihi batas ${config.maxPagesPerSession} halaman per sesi.`);
    const id = uuid();
    await run(
      `INSERT INTO documents(id, session_id, original_name, short_code, stored_path, preview_path, mime, kind, size, pages, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      s.id,
      originalName,
      shortCode(originalName, docs.map((d) => d.short_code)),
      file.path,
      processed.previewPath,
      processed.mime,
      processed.kind,
      file.size,
      processed.pages,
      nowIso(),
    );
    if (s.status === 'waiting_upload') await run("UPDATE sessions SET status = 'uploaded' WHERE id = ?", s.id);
    emitTo(rooms.session(s.id), 'session:updated', await serializeSession((await one<SessionRow>('SELECT * FROM sessions WHERE id = ?', s.id))!));
    res.status(201).json(serializeDocument((await one<DocumentRow>('SELECT * FROM documents WHERE id = ?', id))!));
  } catch (e) {
    await safeUnlink(file.path);
    throw e;
  }
});

/** Hapus file yang belum dikirim */
mobileRouter.delete('/upload/:token/files/:docId', async (req, res) => {
  const s = await activeSessionByToken(req.params.token);
  if (!/^[0-9a-f-]{36}$/i.test(req.params.docId)) throw new HttpError(404, 'Dokumen tidak ditemukan');
  const d = await one<DocumentRow>('SELECT * FROM documents WHERE id = ? AND session_id = ?', req.params.docId, s.id);
  if (!d) throw new HttpError(404, 'Dokumen tidak ditemukan');
  await safeUnlink(d.stored_path);
  if (d.preview_path !== d.stored_path) await safeUnlink(d.preview_path);
  await run('UPDATE documents SET deleted = 1, stored_path = NULL, preview_path = NULL WHERE id = ?', d.id);
  const dto = await serializeSession(s);
  emitTo(rooms.session(s.id), 'session:updated', dto);
  res.json(dto);
});

/** Tombol "Kirim ke Kiosk" */
mobileRouter.post('/upload/:token/submit', async (req, res) => {
  const s = await activeSessionByToken(req.params.token);
  const pending = await all<DocumentRow>('SELECT * FROM documents WHERE session_id = ? AND deleted = 0', s.id);
  if (!pending.length) throw new HttpError(400, 'Pilih minimal satu dokumen.');
  await run('UPDATE documents SET submitted = 1 WHERE session_id = ? AND deleted = 0', s.id);
  // Beri waktu 15 menit untuk memilih mode cetak & membayar
  await run("UPDATE sessions SET status = 'uploaded', expires_at = ? WHERE id = ?", addSeconds(new Date(), 15 * 60).toISOString(), s.id);
  const dto = await serializeSession((await one<SessionRow>('SELECT * FROM sessions WHERE id = ?', s.id))!);
  emitTo(rooms.session(s.id), 'session:submitted', dto);
  res.json(dto);
});

/** Pemilik dokumen: kiosk yang terpasang (X-Kiosk-Key) atau HP pemegang token sesi (X-Session-Token). */
async function canViewDocument(req: Request, d: DocumentRow) {
  const s = await one<SessionRow & { device_key_hash: string | null }>(
    'SELECT s.*, k.device_key_hash FROM sessions s JOIN kiosks k ON k.id = s.kiosk_id WHERE s.id = ?',
    d.session_id,
  );
  if (!s || s.status === 'completed' || s.status === 'cancelled') return false;
  const token = req.headers['x-session-token'];
  if (typeof token === 'string' && token === s.token) return true;
  if (!config.kioskRequireKey) return sessionIdFrom(req) === s.id;
  return verifyKioskKey(s as unknown as KioskRow, kioskKeyFrom(req));
}

/** File pratinjau untuk layar kiosk (PDF / gambar). */
mobileRouter.get('/documents/:id/preview', async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) throw new HttpError(404, 'Pratinjau tidak tersedia');
  const d = await one<DocumentRow>('SELECT * FROM documents WHERE id = ?', req.params.id);
  if (!d || d.deleted || !d.preview_path || !(await canViewDocument(req, d))) throw new HttpError(404, 'Pratinjau tidak tersedia');
  const resolved = fs.realpathSync(d.preview_path);
  if (!resolved.startsWith(fs.realpathSync(config.uploadDir))) throw new HttpError(404, 'Pratinjau tidak tersedia');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', 'inline; filename="preview"');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.type(d.kind === 'image' ? d.mime : 'application/pdf');
  fs.createReadStream(resolved).pipe(res);
});
