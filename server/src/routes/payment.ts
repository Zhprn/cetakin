import { z } from 'zod';
import { config } from '../config.js';
import { createRouter } from '../lib/router.js';
import { HttpError, safeEqual } from '../lib/util.js';
import { getOrder, markPaid, orderDTO } from '../services/orders.js';
import { parseMidtransNotification, verifyMidtransSignature } from '../services/payment.js';

export const paymentRouter = createRouter();

/** Ambil order dan pastikan pemanggil memegang referensi pembayaran rahasia dari QR. */
async function orderByRef(orderId: string, ref: unknown) {
  const o = await getOrder(String(orderId).slice(0, 20));
  if (!o || typeof ref !== 'string' || !o.payment_ref || !safeEqual(ref, o.payment_ref)) throw new HttpError(404, 'Tagihan tidak ditemukan');
  return o;
}

/** Halaman simulasi QRIS (hanya mode mock, otomatis mati di production) */
paymentRouter.get('/pay/:orderId', async (req, res) => {
  if (config.paymentProvider !== 'mock') throw new HttpError(404, 'Tidak tersedia');
  const o = await orderByRef(req.params.orderId, req.query.ref);
  res.json({ ...(await orderDTO(o)), qrString: null, mock: true });
});

paymentRouter.post('/pay/:orderId/simulate', async (req, res) => {
  if (config.paymentProvider !== 'mock') throw new HttpError(404, 'Tidak tersedia');
  const { channel, ref } = z.object({ channel: z.string().max(20).default('GoPay'), ref: z.string().max(100) }).parse(req.body ?? {});
  const o = await orderByRef(req.params.orderId, ref);
  res.json(await orderDTO(await markPaid(o.payment_ref!, channel, o.total)));
});

/** Webhook notifikasi Midtrans (HTTP notification URL: {PUBLIC_URL}/api/payments/midtrans/notification) */
paymentRouter.post('/payments/midtrans/notification', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (config.paymentProvider !== 'midtrans' || !verifyMidtransSignature(body)) throw new HttpError(401, 'Signature tidak valid');
  const n = parseMidtransNotification(body);
  if (n.paid) await markPaid(n.reference, n.channel, n.amount, { confirmed: true });
  res.json({ ok: true });
});
