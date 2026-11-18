import crypto from 'node:crypto';
import { config } from '../config.js';
import { randomToken, safeEqual } from '../lib/util.js';
import type { OrderRow } from '../types.js';

export interface QrisCharge {
  qrString: string;
  reference: string;
  expiresAt: Date;
}

/**
 * Membuat tagihan QRIS.
 * - mock: QR berisi URL halaman simulasi (/pay/:orderId?ref=...) — ref acak wajib cocok, jadi order lain tidak bisa "dibayar" orang iseng.
 * - midtrans: Core API charge dengan payment_type "qris".
 */
export async function createQrisCharge(order: Pick<OrderRow, 'id' | 'total' | 'phone'>): Promise<QrisCharge> {
  const expiresAt = new Date(Date.now() + config.paymentTtl * 1000);

  if (config.paymentProvider === 'midtrans') {
    const base = config.midtransProduction ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com';
    const reference = `${order.id}-${Date.now()}`;
    const res = await fetch(`${base}/v2/charge`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: 'Basic ' + Buffer.from(config.midtransServerKey + ':').toString('base64'),
      },
      body: JSON.stringify({
        payment_type: 'qris',
        transaction_details: { order_id: reference, gross_amount: order.total },
        custom_expiry: { expiry_duration: Math.ceil(config.paymentTtl / 60), unit: 'minute' },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await res.json()) as { qr_string?: string; status_message?: string };
    if (!data.qr_string) throw new Error(`Gagal membuat QRIS: ${data.status_message ?? res.status}`);
    return { qrString: data.qr_string, reference, expiresAt };
  }

  const reference = `TRX-${randomToken(12)}`;
  return { qrString: `${config.publicUrl}/pay/${order.id}?ref=${encodeURIComponent(reference)}`, reference, expiresAt };
}

/** Verifikasi signature notifikasi Midtrans: sha512(order_id + status_code + gross_amount + server_key). */
export function verifyMidtransSignature(body: Record<string, unknown>): boolean {
  if (!config.midtransServerKey || typeof body.signature_key !== 'string') return false;
  const expected = crypto
    .createHash('sha512')
    .update(`${body.order_id}${body.status_code}${body.gross_amount}${config.midtransServerKey}`)
    .digest('hex');
  return safeEqual(expected, body.signature_key);
}

/** Normalisasi notifikasi Midtrans → { reference, paid, amount, channel } */
export function parseMidtransNotification(body: Record<string, unknown>) {
  const status = String(body.transaction_status ?? '');
  return {
    reference: String(body.order_id ?? ''),
    paid: status === 'settlement' || status === 'capture',
    amount: Math.round(Number(body.gross_amount ?? 0)),
    channel: String((body.issuer as string) ?? (body.acquirer as string) ?? 'QRIS').slice(0, 40),
  };
}
