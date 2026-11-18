import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import { config } from './config.js';
import { HttpError } from './lib/util.js';
import { requireAuth, requireSuperAdmin } from './middleware/auth.js';
import { initRealtime } from './realtime.js';
import { authRouter } from './routes/admin/auth.js';
import { customersRouter } from './routes/admin/customers.js';
import { dashboardRouter } from './routes/admin/dashboard.js';
import { kiosksRouter } from './routes/admin/kiosks.js';
import { tariffRouter } from './routes/admin/tariff.js';
import { transactionsRouter } from './routes/admin/transactions.js';
import { usersRouter } from './routes/admin/users.js';
import { kioskRouter } from './routes/kiosk.js';
import { mobileRouter } from './routes/mobile.js';
import { paymentRouter } from './routes/payment.js';
import { ensureSeed } from './seed.js';
import { all, run } from './db.js';
import { enqueuePrint, sweep } from './services/orders.js';

if (ensureSeed()) console.log('✔ Data awal dibuat (login: owner@cetakin.id / admin12345)');

// Order yang terputus saat server mati: lanjutkan cetak
run("UPDATE orders SET status = 'print_paused', failure_reason = 'Server dimulai ulang saat mencetak' WHERE status = 'printing'");
for (const o of all<{ id: string }>("SELECT id FROM orders WHERE status IN ('paid','print_paused')")) enqueuePrint(o.id);

const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true, printerMode: config.printerMode, paymentProvider: config.paymentProvider }));

app.use('/api', kioskRouter);
app.use('/api', mobileRouter);
app.use('/api', paymentRouter);

app.use('/api/admin/auth', authRouter);
app.use('/api/admin/dashboard', requireAuth, dashboardRouter);
app.use('/api/admin/transactions', requireAuth, transactionsRouter);
app.use('/api/admin/customers', requireAuth, customersRouter);
app.use('/api/admin/kiosks', requireAuth, kiosksRouter);
app.use('/api/admin/tariff', requireAuth, tariffRouter);
app.use('/api/admin/users', requireAuth, requireSuperAdmin, usersRouter);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan' }));

// Produksi: sajikan hasil build frontend
const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get('*', (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0]?.message ?? 'Data tidak valid', issues: err.issues });
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server' });
});

const server = http.createServer(app);
initRealtime(server);

setInterval(() => void sweep().catch((e) => console.error('[sweep]', e)), 30_000);
void sweep();

server.listen(config.port, () => {
  console.log(`✔ Cetakin API berjalan di http://localhost:${config.port}`);
  console.log(`  Printer: ${config.printerMode} · Pembayaran: ${config.paymentProvider} · WhatsApp: ${config.whatsappProvider}`);
});
