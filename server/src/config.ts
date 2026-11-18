import path from 'node:path';

const num = (v: string | undefined, d: number) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d);

const dataDir = path.resolve(process.env.DATA_DIR ?? './data');

export const config = {
  port: num(process.env.PORT, 4000),
  publicUrl: (process.env.PUBLIC_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
  jwtSecret: process.env.JWT_SECRET ?? 'cetakin-dev-secret',
  dataDir,
  uploadDir: path.join(dataDir, 'uploads'),
  dbFile: path.join(dataDir, 'cetakin.db'),
  uploadSessionTtl: num(process.env.UPLOAD_SESSION_TTL, 300),
  paymentTtl: num(process.env.PAYMENT_TTL, 600),
  retentionMinutes: num(process.env.RETENTION_MINUTES, 0),
  maxFileSize: 20 * 1024 * 1024,
  paymentProvider: (process.env.PAYMENT_PROVIDER ?? 'mock') as 'mock' | 'midtrans',
  midtransServerKey: process.env.MIDTRANS_SERVER_KEY ?? '',
  midtransProduction: process.env.MIDTRANS_IS_PRODUCTION === 'true',
  whatsappProvider: (process.env.WHATSAPP_PROVIDER ?? 'console') as 'console' | 'fonnte',
  fonnteToken: process.env.FONNTE_TOKEN ?? '',
  printerMode: (process.env.PRINTER_MODE ?? 'mock') as 'mock' | 'cups',
  mockSecondsPerPage: num(process.env.MOCK_PRINT_SECONDS_PER_PAGE, 1.2),
  companyName: 'PT Cetakin Gralana Prima',
};
