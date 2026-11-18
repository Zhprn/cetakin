import crypto from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { createRouter } from '../lib/router.js';
import { HttpError } from '../lib/util.js';
import { getOrder, markPaid, serializeOrder } from '../services/orders.js';
import { parseMidtransNotification } from '../services/payment.js';

export const paymentRouter = createRouter();

/** Halaman simulasi QRIS (mode mock) — dibuka dari HP saat scan QR pembayaran. */
paymentRouter.get('/pay/:orderId', (req, res) => {
  const o = getOrder(req.params.orderId);
  if (!o) throw new HttpError(404, 'Tagihan tidak ditemukan');
  const dto = serializeOrder(o);
  res.json({ ...dto, qrString: null, mock: config.paymentProvider === 'mock' });
});

paymentRouter.post('/pay/:orderId/simulate', async (req, res) => {
  if (config.paymentProvider !== 'mock') throw new HttpError(403, 'Simulasi pembayaran hanya tersedia di mode mock');
  const { channel } = z.object({ channel: z.string().default('GoPay') }).parse(req.body ?? {});
  const o = getOrder(req.params.orderId);
  if (!o) throw new HttpError(404, 'Tagihan tidak ditemukan');
  const paid = await markPaid(o.payment_ref ?? o.id, channel);
  res.json(serializeOrder(paid));
});

/** Webhook notifikasi Midtrans (HTTP notification URL: {API}/api/payments/midtrans/notification) */
paymentRouter.post('/payments/midtrans/notification', async (req, res) => {
  const body = req.body as Record<string, string>;
  const expected = crypto
    .createHash('sha512')
    .update(`${body.order_id}${body.status_code}${body.gross_amount}${config.midtransServerKey}`)
    .digest('hex');
  if (!config.midtransServerKey || expected !== body.signature_key) throw new HttpError(401, 'Signature tidak valid');
  const n = parseMidtransNotification(body);
  if (n.paid) await markPaid(n.reference, n.channel);
  res.json({ ok: true });
});
