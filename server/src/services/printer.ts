import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PDFDocument } from 'pdf-lib';
import { config } from '../config.js';
import { one, run, nowIso } from '../db.js';
import type { DocumentRow, KioskRow, PageSelection, PrintMode } from '../types.js';

const execFileAsync = promisify(execFile);

export class PrinterError extends Error {}

export interface PrintPage {
  doc: DocumentRow;
  page: number;
  mode: Exclude<PrintMode, 'skip'>;
}

export interface PrintJob {
  jobId: string;
  kiosk: KioskRow;
  pages: PrintPage[];
  /** dipanggil setiap satu halaman selesai dicetak */
  onPage: (page: PrintPage) => Promise<void>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Mengurangi kertas & tinta di kiosk setelah satu halaman tercetak. */
export async function consumeSupplies(kioskId: number, mode: 'bw' | 'color') {
  await run(
    `UPDATE kiosks SET paper_sheets = GREATEST(paper_sheets - 1, 0),
       ink_black_pct = GREATEST(ink_black_pct - ?, 0),
       ink_color_pct = GREATEST(ink_color_pct - ?, 0),
       last_heartbeat = ?
     WHERE id = ?`,
    mode === 'bw' ? 0.04 : 0.02,
    mode === 'color' ? 0.12 : 0,
    nowIso(),
    kioskId,
  );
}

/** Pemeriksaan kesiapan printer sebelum mengirim job (flowchart: "Printer siap?"). */
export function checkReady(kiosk: KioskRow, pages: PrintPage[]): string | null {
  if (!kiosk.active) return 'Kiosk nonaktif';
  if (kiosk.printer_status === 'offline') return 'Printer offline';
  if (kiosk.printer_status === 'paused') return 'Printer dijeda oleh admin';
  if (kiosk.printer_status === 'error') return kiosk.printer_message ?? 'Printer bermasalah';
  if (kiosk.paper_sheets <= 0) return 'Kertas habis';
  if (pages.some((p) => p.mode === 'bw') && kiosk.ink_black_pct <= 0) return 'Tinta hitam habis';
  if (pages.some((p) => p.mode === 'color') && kiosk.ink_color_pct <= 0) return 'Tinta warna habis';
  return null;
}

/** Printer simulasi: mencetak halaman satu per satu dan gagal bila kertas/tinta habis di tengah jalan. */
async function mockPrint(job: PrintJob) {
  for (const p of job.pages) {
    await sleep(config.mockSecondsPerPage * 1000);
    const k = (await one<KioskRow>('SELECT * FROM kiosks WHERE id = ?', job.kiosk.id))!;
    if (k.printer_status !== 'online') throw new PrinterError(k.printer_message ?? 'Printer berhenti');
    if (k.paper_sheets <= 0) throw new PrinterError('Kertas habis (paper out)');
    if (p.mode === 'color' && k.ink_color_pct <= 0) throw new PrinterError('Tinta warna habis');
    if (k.ink_black_pct <= 0) throw new PrinterError('Tinta hitam habis');
    await job.onPage(p);
  }
}

/** Gabungkan halaman terpilih menjadi satu PDF untuk dikirim ke printer. */
async function buildPdf(pages: PrintPage[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const cache = new Map<string, PDFDocument>();
  for (const p of pages) {
    const src = p.doc.preview_path;
    if (!src) throw new PrinterError(`Dokumen ${p.doc.original_name} belum bisa dirender (LibreOffice tidak tersedia)`);
    if (p.doc.kind === 'image') {
      const bytes = await fs.readFile(src);
      const img = p.doc.mime === 'image/png' ? await out.embedPng(bytes) : await out.embedJpg(bytes);
      const A4 = [595.28, 841.89] as const;
      const [w, h] = img.width > img.height ? [A4[1], A4[0]] : A4;
      const scale = Math.min((w - 36) / img.width, (h - 36) / img.height);
      out.addPage([w, h]).drawImage(img, {
        x: (w - img.width * scale) / 2,
        y: (h - img.height * scale) / 2,
        width: img.width * scale,
        height: img.height * scale,
      });
      continue;
    }
    let doc = cache.get(src);
    if (!doc) {
      doc = await PDFDocument.load(await fs.readFile(src));
      cache.set(src, doc);
    }
    const [copied] = await out.copyPages(doc, [p.page - 1]);
    out.addPage(copied);
  }
  return out.save();
}

/**
 * Driver CUPS untuk mini-PC Linux: halaman dikelompokkan per mode (B/W / warna) berurutan,
 * dikirim lewat `lp` (argumen array, tanpa shell → aman dari command injection), lalu dipantau lewat `lpstat`.
 * Nama printer diambil dari kolom kiosk.location bila diawali "cups:" (mis. "cups:HP_Smart_Tank").
 */
async function cupsPrint(job: PrintJob) {
  const raw = job.kiosk.location.startsWith('cups:') ? job.kiosk.location.slice(5) : null;
  const printer = raw && /^[A-Za-z0-9_.-]{1,64}$/.test(raw) ? raw : null;
  const groups: PrintPage[][] = [];
  for (const p of job.pages) {
    const last = groups[groups.length - 1];
    if (last && last[0].mode === p.mode) last.push(p);
    else groups.push([p]);
  }
  for (const [i, group] of groups.entries()) {
    const file = path.join(config.uploadDir, `${job.jobId}-${i}.pdf`);
    await fs.writeFile(file, await buildPdf(group));
    const args = [...(printer ? ['-d', printer] : []), '-t', job.jobId, '-o', group[0].mode === 'bw' ? 'ColorModel=Gray' : 'ColorModel=RGB', file];
    const { stdout } = await execFileAsync('lp', args).catch((e: Error) => {
      throw new PrinterError(`Gagal mengirim ke printer: ${e.message}`);
    });
    const cupsJob = stdout.match(/request id is (\S+)/)?.[1];
    let done = 0;
    for (let t = 0; t < 600; t++) {
      await sleep(1000);
      const { stdout: q } = await execFileAsync('lpstat', ['-o']).catch(() => ({ stdout: '' }));
      const pending = cupsJob ? q.includes(cupsJob) : false;
      const estimate = pending ? Math.min(group.length - 1, Math.floor(t / 3)) : group.length;
      while (done < estimate) await job.onPage(group[done++]);
      if (!pending) break;
    }
    await fs.unlink(file).catch(() => {});
    if (done < group.length) throw new PrinterError('Printer tidak merespons (timeout)');
  }
}

export async function sendToPrinter(job: PrintJob) {
  if (config.printerMode === 'cups') return cupsPrint(job);
  return mockPrint(job);
}

export function expandSelection(selection: PageSelection[], docs: DocumentRow[]): PrintPage[] {
  const byId = new Map(docs.map((d) => [d.id, d]));
  const pages: PrintPage[] = [];
  for (const s of selection) {
    const doc = byId.get(s.docId);
    if (!doc || s.mode === 'skip') continue;
    pages.push({ doc, page: s.page, mode: s.mode });
  }
  return pages;
}
