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
/** Masalah di file order (bukan di printer): order gagal, tapi kiosk tidak dikunci. */
export class DocumentError extends PrinterError {}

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
    if (!src) throw new DocumentError(`Dokumen ${p.doc.original_name} belum bisa dirender (LibreOffice tidak tersedia)`);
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
 * Nama printer dari kolom kiosk.location bila diawali "printer:" atau "cups:"
 * (mis. "printer:EPSON L120 Series"). Kosong → printer default sistem.
 */
function printerName(kiosk: KioskRow): string | null {
  const raw = kiosk.location.match(/^(?:printer|cups):(.+)$/)?.[1]?.trim();
  return raw && /^[\w .()-]{1,128}$/.test(raw) ? raw : null;
}

interface Spooler {
  /** Kirim satu file PDF ke antrean printer; hasilnya penanda job untuk poll(). */
  submit(file: string, color: boolean, title: string): Promise<string | undefined>;
  /** Status job di antrean. Melempar PrinterError bila printer bermasalah. */
  poll(handle: string | undefined): Promise<{ pending: boolean; printed?: number }>;
}

/**
 * Halaman dikelompokkan per mode (B/W / warna) berurutan, tiap kelompok satu job printer,
 * lalu antrean dipantau tiap detik untuk progres per halaman.
 */
async function spoolPrint(job: PrintJob, spooler: Spooler) {
  const groups: PrintPage[][] = [];
  for (const p of job.pages) {
    const last = groups[groups.length - 1];
    if (last && last[0].mode === p.mode) last.push(p);
    else groups.push([p]);
  }
  for (const [i, group] of groups.entries()) {
    const title = `${job.jobId}-${i}`;
    const file = path.join(config.uploadDir, `${title}.pdf`);
    await fs.writeFile(file, await buildPdf(group));
    try {
      const handle = await spooler.submit(file, group[0].mode === 'color', title);
      let done = 0;
      let fails = 0;
      for (let t = 0; t < 600; t++) {
        await sleep(1000);
        // Cek antrean sesekali gagal saat spooler sibuk mencetak: baru dianggap error bila 5x berturut-turut
        const s = await spooler.poll(handle).then(
          (r) => ((fails = 0), r),
          (e: unknown) => {
            if (++fails >= 5) throw e;
            return null;
          },
        );
        if (!s) continue;
        // shortcut: spooler tidak tahu kapan kertas benar-benar keluar; fallback estimasi ~3 detik/halaman
        const estimate = s.pending ? Math.min(group.length - 1, Math.max(s.printed ?? 0, Math.floor(t / 3))) : group.length;
        while (done < estimate) await job.onPage(group[done++]);
        if (!s.pending) break;
      }
      if (done < group.length) throw new PrinterError('Printer tidak merespons (timeout)');
    } finally {
      await fs.unlink(file).catch(() => {});
    }
  }
}

/** CUPS (mini-PC Linux): `lp` dengan argumen array, tanpa shell → aman dari command injection. */
function cupsSpooler(printer: string | null): Spooler {
  return {
    async submit(file, color, title) {
      const args = [...(printer ? ['-d', printer] : []), '-t', title, '-o', color ? 'ColorModel=RGB' : 'ColorModel=Gray', file];
      const { stdout } = await execFileAsync('lp', args).catch((e: Error) => {
        throw new PrinterError(`Gagal mengirim ke printer: ${e.message}`);
      });
      return stdout.match(/request id is (\S+)/)?.[1];
    },
    async poll(cupsJob) {
      const { stdout } = await execFileAsync('lpstat', ['-o']).catch(() => ({ stdout: '' }));
      return { pending: cupsJob ? stdout.includes(cupsJob) : false };
    },
  };
}

/** Jalankan skrip PowerShell; parameter lewat env var (bukan disisipkan ke skrip) → aman dari injection. */
/** stderr PowerShell bisa berupa CLIXML (dengan -EncodedCommand): ambil teks biasa + isi <S S="Error">, buang XML progres. */
export function psStderr(stderr: string): string {
  const decode = (s: string) =>
    s
      .replace(/_x([0-9A-F]{4})_/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  const errors = [...stderr.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)].map((m) => decode(m[1]));
  const plain = stderr.replace(/#< CLIXML/g, '').replace(/<Objs[\s\S]*?(<\/Objs>|$)/g, '');
  return [plain, ...errors].join(' ').replace(/\s+/g, ' ').trim();
}

// Timeout longgar: di PC baru, pemakaian pertama Get-Printer "Preparing modules for first use" bisa > 30 detik
async function powershell(script: string, env: Record<string, string>, timeout = 120_000) {
  // ProgressPreference: progress bar PowerShell ditulis ke stderr sebagai XML (CLIXML) dan terbaca sebagai error
  // Penanda selesai: sebagian driver printer membuat powershell.exe crash saat keluar, padahal skrip (dan job) sudah beres
  const wrapped = `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; try { ${script} } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }; [Console]::Out.WriteLine('${PS_DONE}'); [Console]::Out.Flush()`;
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(wrapped, 'utf16le').toString('base64')];
  const stdout = await execFileAsync('powershell.exe', args, { env: { ...process.env, ...env }, timeout, windowsHide: true }).then(
    (r) => r.stdout,
    (e: Error & { stdout?: string; stderr?: string; killed?: boolean; code?: number | string }) => {
      if (e.stdout?.includes(PS_DONE)) return e.stdout;
      if (e.killed) throw new PrinterError('Printer Windows tidak merespons (timeout). Cek printer lalu coba lagi.');
      throw new PrinterError(`Printer Windows: ${psStderr(e.stderr ?? '') || `PowerShell berhenti tanpa pesan (kode ${e.code})`}`);
    },
  );
  return stdout.replace(PS_DONE, '').trim();
}
const PS_DONE = 'CETAKIN_PS_DONE';

/** Render PDF per halaman (WinRT Windows.Data.Pdf) lalu cetak lewat System.Drawing.Printing, tanpa dialog. */
const WIN_PRINT_PS = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime, System.Drawing
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$ext = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$script:asOp = $ext | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
$script:asAct = $ext | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1
function Wait-Op($op, [type]$t) { $task = $script:asOp.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(); $task.Result }
$file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:CETAKIN_FILE)) ([Windows.Storage.StorageFile])
$script:pdf = Wait-Op ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
$script:i = 0
$doc = New-Object System.Drawing.Printing.PrintDocument
$doc.DocumentName = $env:CETAKIN_TITLE
if ($env:CETAKIN_PRINTER) { $doc.PrinterSettings.PrinterName = $env:CETAKIN_PRINTER }
if (-not $doc.PrinterSettings.IsValid) { throw "Printer '$($doc.PrinterSettings.PrinterName)' tidak ditemukan" }
$doc.DefaultPageSettings.Color = $env:CETAKIN_COLOR -eq '1'
$doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController
$doc.add_QueryPageSettings({ param($s, $e)
  $p = $script:pdf.GetPage($script:i); $e.PageSettings.Landscape = $p.Size.Width -gt $p.Size.Height })
$doc.add_PrintPage({ param($s, $e)
  $page = $script:pdf.GetPage($script:i)
  $opt = New-Object Windows.Data.Pdf.PdfPageRenderOptions
  $opt.DestinationWidth = [uint32]($page.Size.Width * 200 / 96)
  $ms = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  $script:asAct.Invoke($null, @($page.RenderToStreamAsync($ms, $opt))).Wait()
  $img = [System.Drawing.Image]::FromStream([System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($ms.GetInputStreamAt(0)))
  $area = $e.Graphics.VisibleClipBounds
  $k = [Math]::Min($area.Width / $img.Width, $area.Height / $img.Height)
  $w = $img.Width * $k; $h = $img.Height * $k
  $e.Graphics.DrawImage($img, $area.X + ($area.Width - $w) / 2, $area.Y + ($area.Height - $h) / 2, $w, $h)
  $img.Dispose(); $ms.Dispose()
  $script:i++
  $e.HasMorePages = $script:i -lt $script:pdf.PageCount })
$doc.Print()`;

/** Status printer + job (berdasarkan nama dokumen) dari spooler Windows, sebagai JSON. */
const WIN_STATUS_PS = `
$name = $env:CETAKIN_PRINTER
if (-not $name) { Add-Type -AssemblyName System.Drawing; $name = (New-Object System.Drawing.Printing.PrinterSettings).PrinterName }
$p = Get-Printer -Name $name
$j = @(Get-PrintJob -PrinterName $name | Where-Object { $_.DocumentName -eq $env:CETAKIN_TITLE })[0]
@{ printer = "$($p.PrinterStatus)"; pending = [bool]$j; printed = [int]$j.PagesPrinted; job = "$($j.JobStatus)" } | ConvertTo-Json -Compress`;

/** Urutan penting: status spesifik dicek sebelum "Error" yang umum. */
const WIN_ERRORS: [string, string][] = [
  ['Offline', 'Printer offline (cek kabel USB / daya printer)'],
  ['PaperOut', 'Kertas habis (paper out)'],
  ['PaperJam', 'Kertas macet'],
  ['PaperProblem', 'Masalah kertas di printer'],
  ['NoToner', 'Tinta habis'],
  ['DoorOpen', 'Penutup printer terbuka'],
  ['UserIntervention', 'Printer butuh penanganan petugas'],
  ['NotAvailable', 'Printer tidak tersedia'],
  ['Paused', 'Printer dijeda di Windows'],
  ['Blocked', 'Job tertahan di antrean printer'],
  ['Error', 'Printer error'],
];
export function winError(printerStatus: string, jobStatus: string): string | null {
  const flags = `${printerStatus},${jobStatus}`.split(/[,\s]+/);
  return WIN_ERRORS.find(([k]) => flags.includes(k))?.[1] ?? null;
}

/** Windows (PC kiosk dengan printer USB): tanpa aplikasi tambahan, hanya PowerShell bawaan. */
function windowsSpooler(printer: string | null): Spooler {
  const status = async (title: string) => {
    const s = JSON.parse(await powershell(WIN_STATUS_PS, { CETAKIN_PRINTER: printer ?? '', CETAKIN_TITLE: title })) as {
      printer: string;
      pending: boolean;
      printed: number;
      job: string;
    };
    const err = winError(s.printer, s.job);
    if (err) throw new PrinterError(err);
    return s;
  };
  return {
    async submit(file, color, title) {
      await status(title); // printer siap? (cek sebelum job masuk antrean)
      await powershell(WIN_PRINT_PS, { CETAKIN_FILE: file, CETAKIN_TITLE: title, CETAKIN_PRINTER: printer ?? '', CETAKIN_COLOR: color ? '1' : '0' }, 300_000);
      return title;
    },
    poll: (title) => status(title!),
  };
}

export async function sendToPrinter(job: PrintJob) {
  if (config.printerMode === 'cups') return spoolPrint(job, cupsSpooler(printerName(job.kiosk)));
  if (config.printerMode === 'windows') return spoolPrint(job, windowsSpooler(printerName(job.kiosk)));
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
