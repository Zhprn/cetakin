import { config } from '../config.js';
import { nowIso, run } from '../db.js';
import { maskPhone, rupiah, toWhatsAppNumber } from '../lib/util.js';
import type { OrderRow } from '../types.js';

/** Kirim pesan WhatsApp. Provider: console (log saja) atau Fonnte (https://fonnte.com). */
export async function sendWhatsApp(phone: string, message: string): Promise<boolean> {
  let status = 'sent';
  try {
    if (config.whatsappProvider === 'fonnte' && config.fonnteToken) {
      const res = await fetch('https://api.fonnte.com/send', {
        method: 'POST',
        headers: { Authorization: config.fonnteToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: toWhatsAppNumber(phone), message }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) status = `failed:${res.status}`;
    } else {
      console.log(`\n[WhatsApp → ${maskPhone(phone)}]\n${message}\n`);
    }
  } catch (e) {
    status = `failed:${(e as Error).message}`;
  }
  // Log hanya menyimpan nomor tersamar, tidak menyimpan isi lengkap nomor
  await run('INSERT INTO message_log(phone, message, status, created_at) VALUES (?, ?, ?, ?)', maskPhone(phone), message, status, nowIso()).catch(
    () => {},
  );
  return status === 'sent';
}

export function receiptMessage(o: OrderRow, kioskName: string): string {
  const lines = [`*Struk Cetakin* — Order #${o.id}`, `Print Job ID: ${o.print_job_id}`, `Kiosk: ${kioskName}`, `Dokumen: ${o.file_names}`, ''];
  if (o.bw_pages) lines.push(`Hitam-putih  ${o.bw_pages} × ${rupiah(o.price_bw)} = ${rupiah(o.bw_pages * o.price_bw)}`);
  if (o.color_pages) lines.push(`Berwarna     ${o.color_pages} × ${rupiah(o.price_color)} = ${rupiah(o.color_pages * o.price_color)}`);
  if (o.discount) lines.push(`Promo ${o.promo_name ?? ''}: -${rupiah(o.discount)}`);
  lines.push(`Biaya layanan: ${rupiah(o.service_fee)}`);
  lines.push(`*Total: ${rupiah(o.total)}*`);
  lines.push(`Dibayar via ${o.payment_method ?? 'QRIS'}${o.payment_channel ? ' · ' + o.payment_channel : ''}`);
  lines.push('', 'Ambil hasil cetak di slot output kiosk. File dihapus otomatis setelah selesai.', config.companyName);
  return lines.join('\n');
}
