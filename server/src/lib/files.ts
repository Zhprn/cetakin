import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { HttpError } from './util.js';

const execFileAsync = promisify(execFile);

export const ALLOWED = {
  pdf: ['application/pdf'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  image: ['image/jpeg', 'image/png'],
} as const;

export type FileKind = 'pdf' | 'docx' | 'image';

/** Validasi format berdasarkan magic bytes (bukan hanya ekstensi/mime dari klien). */
export async function detectKind(filePath: string, originalName: string): Promise<{ kind: FileKind; mime: string }> {
  const fh = await fs.open(filePath, 'r');
  const buf = Buffer.alloc(8);
  await fh.read(buf, 0, 8, 0);
  await fh.close();
  const ext = path.extname(originalName).toLowerCase();

  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return { kind: 'pdf', mime: ALLOWED.pdf[0] };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: 'image', mime: 'image/jpeg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return { kind: 'image', mime: 'image/png' };
  if (buf[0] === 0x50 && buf[1] === 0x4b && ext === '.docx') {
    const zip = await JSZip.loadAsync(await fs.readFile(filePath));
    if (zip.file('word/document.xml')) {
      if (zip.file('word/vbaProject.bin')) throw new HttpError(400, 'Dokumen berisi macro dan tidak diizinkan.', 'UNSAFE_FILE');
      return { kind: 'docx', mime: ALLOWED.docx[0] };
    }
  }
  throw new HttpError(400, 'Format file tidak didukung. Gunakan PDF, DOCX, JPG, atau PNG.', 'INVALID_FORMAT');
}

/** Pemeriksaan keamanan dasar PDF: tolak PDF terenkripsi / berisi JavaScript / file tertanam. */
async function checkPdfSafety(filePath: string) {
  const raw = (await fs.readFile(filePath)).toString('latin1');
  if (/\/JavaScript|\/JS\s*[(<]|\/Launch|\/EmbeddedFile/.test(raw)) {
    throw new HttpError(400, 'PDF berisi skrip atau lampiran tertanam dan tidak diizinkan.', 'UNSAFE_FILE');
  }
}

export async function countPdfPages(filePath: string): Promise<number> {
  try {
    const pdf = await PDFDocument.load(await fs.readFile(filePath), { updateMetadata: false });
    return pdf.getPageCount();
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    if (/encrypt/i.test(msg)) throw new HttpError(400, 'PDF terkunci password. Buka kuncinya terlebih dahulu.', 'ENCRYPTED');
    throw new HttpError(400, 'PDF rusak atau tidak dapat dibaca.', 'CORRUPT_FILE');
  }
}

let sofficeChecked: string | null | undefined;
async function findSoffice(): Promise<string | null> {
  if (sofficeChecked !== undefined) return sofficeChecked;
  const candidates =
    process.platform === 'win32'
      ? ['C:\\Program Files\\LibreOffice\\program\\soffice.exe', 'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe']
      : ['soffice', 'libreoffice', '/usr/bin/soffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice'];
  for (const c of candidates) {
    try {
      await execFileAsync(c, ['--version'], { timeout: 15000 });
      sofficeChecked = c;
      return c;
    } catch {
      /* coba kandidat berikutnya */
    }
  }
  sofficeChecked = null;
  return null;
}

/** Konversi DOCX -> PDF lewat LibreOffice (headless) bila tersedia. */
export async function convertDocxToPdf(filePath: string): Promise<string | null> {
  const soffice = await findSoffice();
  if (!soffice) return null;
  const outDir = path.dirname(filePath);
  // File disimpan dengan nama acak .bin; LibreOffice butuh ekstensi .docx untuk mengenali formatnya
  const tmp = filePath.replace(/\.[^.]+$/, '') + '.docx';
  try {
    await fs.copyFile(filePath, tmp);
    await execFileAsync(soffice, ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', outDir, tmp], { timeout: 120000 });
    const out = filePath.replace(/\.[^.]+$/, '') + '.pdf';
    await fs.access(out);
    return out;
  } catch {
    return null;
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
}

/** Jumlah halaman DOCX dari metadata docProps/app.xml (fallback bila LibreOffice tidak tersedia). */
async function countDocxPagesFromMeta(filePath: string): Promise<number> {
  const zip = await JSZip.loadAsync(await fs.readFile(filePath));
  const app = await zip.file('docProps/app.xml')?.async('string');
  const m = app?.match(/<Pages>(\d+)<\/Pages>/);
  if (m) return Math.max(1, Number(m[1]));
  // Perkiraan kasar: hitung page break + 1
  const doc = (await zip.file('word/document.xml')?.async('string')) ?? '';
  const breaks = (doc.match(/w:type="page"|<w:lastRenderedPageBreak\/>/g) ?? []).length;
  return Math.max(1, breaks + 1);
}

export interface ProcessedFile {
  kind: FileKind;
  mime: string;
  pages: number;
  previewPath: string | null;
}

/** Validasi format & keamanan, lalu hitung halaman (flowchart: "Validasi format dan keamanan file" → "Rendering dokumen dan menghitung halaman"). */
export async function processUpload(filePath: string, originalName: string, size: number): Promise<ProcessedFile> {
  if (size <= 0) throw new HttpError(400, 'File kosong.', 'EMPTY_FILE');
  const { kind, mime } = await detectKind(filePath, originalName);

  if (kind === 'pdf') {
    await checkPdfSafety(filePath);
    const pages = await countPdfPages(filePath);
    if (pages < 1) throw new HttpError(400, 'PDF tidak memiliki halaman.', 'EMPTY_FILE');
    return { kind, mime, pages, previewPath: filePath };
  }
  if (kind === 'docx') {
    const pdf = await convertDocxToPdf(filePath);
    if (pdf) return { kind, mime, pages: await countPdfPages(pdf), previewPath: pdf };
    return { kind, mime, pages: await countDocxPagesFromMeta(filePath), previewPath: null };
  }
  return { kind, mime, pages: 1, previewPath: filePath };
}

export async function safeUnlink(p: string | null | undefined) {
  if (!p) return;
  try {
    await fs.unlink(p);
  } catch {
    /* sudah terhapus */
  }
}
