import { createRouter } from '../lib/router.js';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { config } from '../config.js';
import { all, nowIso, one, run } from '../db.js';
import { processUpload, safeUnlink } from '../lib/files.js';
import { addSeconds, HttpError, shortCode, uuid } from '../lib/util.js';
import { emitTo, rooms } from '../realtime.js';
import type { DocumentRow, SessionRow } from '../types.js';
import { serializeDocument, serializeSession } from './kiosk.js';

export const mobileRouter = createRouter();

const upload = multer({
  storage: multer.diskStorage({
    destination: config.uploadDir,
    filename: (_req, file, cb) => cb(null, `${uuid()}${path.extname(file.originalname).toLowerCase().slice(0, 6)}`),
  }),
  limits: { fileSize: config.maxFileSize, files: 10 },
});

function activeSessionByToken(token: string) {
  const s = one<SessionRow>('SELECT * FROM sessions WHERE token = ?', token);
  if (!s) throw new HttpError(404, 'QR tidak valid. Scan ulang QR di layar kiosk.');
  if (['cancelled', 'expired', 'completed'].includes(s.status) || new Date(s.expires_at) < new Date()) {
    if (s.status === 'ordered') return s;
    throw new HttpError(410, 'Sesi sudah berakhir. Scan ulang QR di layar kiosk.', 'SESSION_ENDED');
  }
  return s;
}

/** Halaman HP setelah scan QR */
mobileRouter.get('/upload/:token', (req, res) => {
  // Bisa juga dibuka lewat URL pendek cetakin.id/k/CTK-A01 (diketik manual): ambil sesi aktif terbaru di kiosk tersebut
  const s =
    one<SessionRow>('SELECT * FROM sessions WHERE token = ?', req.params.token) ??
    one<SessionRow>(
      `SELECT s.* FROM sessions s JOIN kiosks k ON k.id = s.kiosk_id
       WHERE k.code = ? AND s.status IN ('waiting_upload','uploaded') AND s.expires_at > ? ORDER BY s.created_at DESC LIMIT 1`,
      req.params.token.toUpperCase(),
      nowIso(),
    );
  if (!s) throw new HttpError(404, 'QR tidak valid. Scan ulang QR di layar kiosk.');
  res.json(serializeSession(s));
});

/** Upload file dari HP (validasi format & keamanan, hitung halaman) */
mobileRouter.post('/upload/:token/files', (req, res, next) => {
  upload.single('file')(req, res, async (err: unknown) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') throw new HttpError(413, 'Ukuran file melebihi 20 MB.');
        throw err;
      }
      const s = activeSessionByToken(req.params.token);
      if (s.status === 'ordered') throw new HttpError(400, 'Tagihan sudah dibuat. Tekan "Kembali" di kiosk untuk menambah dokumen.');
      const file = req.file;
      if (!file) throw new HttpError(400, 'Tidak ada file yang dipilih.');
      // multer membaca nama dalam latin1 — kembalikan ke UTF-8
      const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
      try {
        const processed = await processUpload(file.path, originalName, file.size);
        const taken = all<{ short_code: string }>('SELECT short_code FROM documents WHERE session_id = ? AND deleted = 0', s.id).map(
          (r) => r.short_code,
        );
        const id = uuid();
        run(
          `INSERT INTO documents(id, session_id, original_name, short_code, stored_path, preview_path, mime, kind, size, pages, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          s.id,
          originalName,
          shortCode(originalName, taken),
          file.path,
          processed.previewPath,
          processed.mime,
          processed.kind,
          file.size,
          processed.pages,
          nowIso(),
        );
        if (s.status === 'waiting_upload') run("UPDATE sessions SET status = 'uploaded' WHERE id = ?", s.id);
        const dto = serializeSession(one<SessionRow>('SELECT * FROM sessions WHERE id = ?', s.id)!);
        emitTo(rooms.session(s.id), 'session:updated', dto);
        res.status(201).json(serializeDocument(one<DocumentRow>('SELECT * FROM documents WHERE id = ?', id)!));
      } catch (e) {
        await safeUnlink(file.path);
        throw e;
      }
    } catch (e) {
      next(e);
    }
  });
});

/** Hapus file yang belum dikirim */
mobileRouter.delete('/upload/:token/files/:docId', async (req, res) => {
  const s = activeSessionByToken(req.params.token);
  const d = one<DocumentRow>('SELECT * FROM documents WHERE id = ? AND session_id = ?', req.params.docId, s.id);
  if (!d) throw new HttpError(404, 'Dokumen tidak ditemukan');
  await safeUnlink(d.stored_path);
  if (d.preview_path !== d.stored_path) await safeUnlink(d.preview_path);
  run('UPDATE documents SET deleted = 1, stored_path = NULL, preview_path = NULL WHERE id = ?', d.id);
  const dto = serializeSession(s);
  emitTo(rooms.session(s.id), 'session:updated', dto);
  res.json(dto);
});

/** Tombol "Kirim ke Kiosk" */
mobileRouter.post('/upload/:token/submit', (req, res) => {
  const s = activeSessionByToken(req.params.token);
  const pending = all<DocumentRow>('SELECT * FROM documents WHERE session_id = ? AND deleted = 0', s.id);
  if (!pending.length) throw new HttpError(400, 'Pilih minimal satu dokumen.');
  run('UPDATE documents SET submitted = 1 WHERE session_id = ? AND deleted = 0', s.id);
  // Beri waktu 15 menit untuk memilih mode cetak & membayar
  run(
    "UPDATE sessions SET status = 'uploaded', expires_at = ? WHERE id = ?",
    addSeconds(new Date(), 15 * 60).toISOString(),
    s.id,
  );
  const dto = serializeSession(one<SessionRow>('SELECT * FROM sessions WHERE id = ?', s.id)!);
  emitTo(rooms.session(s.id), 'session:submitted', dto);
  res.json(dto);
});

/** File pratinjau untuk layar kiosk (PDF / gambar). Hanya selama file belum dihapus. */
mobileRouter.get('/documents/:id/preview', (req, res) => {
  const d = one<DocumentRow>('SELECT * FROM documents WHERE id = ?', req.params.id);
  if (!d || d.deleted || !d.preview_path || !fs.existsSync(d.preview_path)) throw new HttpError(404, 'Pratinjau tidak tersedia');
  const s = one<SessionRow>('SELECT * FROM sessions WHERE id = ?', d.session_id);
  if (!s || s.status === 'completed' || s.status === 'cancelled') throw new HttpError(410, 'Sesi sudah berakhir');
  res.setHeader('Cache-Control', 'private, no-store');
  res.type(d.kind === 'image' ? d.mime : 'application/pdf');
  fs.createReadStream(d.preview_path).pipe(res);
});
