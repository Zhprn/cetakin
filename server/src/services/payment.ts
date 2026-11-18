import { config } from '../config.js';
import { randomToken } from '../lib/util.js';
import type { OrderRow } from '../types.js';

export interface QrisCharge {
  qrString: string;
  reference: string;
  expiresAt: Date;
}

/**
 * Membuat tagihan QRIS.
 * - mock: QR berisi URL halaman simulasi pembayaran (/pay/:orderId) agar bisa di-scan dari HP saat demo.
 * - midtrans: Core API charge dengan payment_type "qris".
 */
export async function createQrisCharge(order: Pick<OrderRow, 'id' | 'total' | 'phone'>): Promise<QrisCharge> {
  const expiresAt = new Date(Date.now() + config.paymentTtl * 1000);

  if (config.paymentProvider === 'midtrans' && config.midtransServerKey) {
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
        customer_details: { phone: order.phone },
        custom_expiry: { expiry_duration: Math.ceil(config.paymentTtl / 60), unit: 'minute' },
      }),
    });
    const data = (await res.json()) as { qr_string?: string; status_message?: string };
    if (!data.qr_string) throw new Error(`Gagal membuat QRIS: ${data.status_message ?? res.status}`);
    return { qrString: data.qr_string, reference, expiresAt };
  }

  const reference = `TRX-${randomToken(4).toUpperCase().replace(/[^A-Z0-9]/g, 'X').slice(0, 6)}`;
  return { qrString: `${config.publicUrl}/pay/${order.id}?ref=${reference}`, reference, expiresAt };
}

/** Normalisasi notifikasi Midtrans → { reference, paid, channel } */
export function parseMidtransNotification(body: Record<string, unknown>) {
  const status = String(body.transaction_status ?? '');
  return {
    reference: String(body.order_id ?? ''),
    paid: status === 'settlement' || status === 'capture',
    expired: status === 'expire' || status === 'cancel' || status === 'deny',
    channel: String((body.issuer as string) ?? (body.acquirer as string) ?? 'QRIS'),
  };
}
