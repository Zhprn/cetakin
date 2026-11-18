import fs from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { config } from './config.js';

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(config.uploadDir, { recursive: true });

export const db = new DatabaseSync(config.dbFile);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS kiosks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,          -- CTK-A01
  letter TEXT NOT NULL,               -- A
  name TEXT NOT NULL,                 -- Kiosk A · Lt. 1
  location TEXT NOT NULL DEFAULT '',
  theme TEXT NOT NULL DEFAULT 'dark', -- dark (Layar Awal Hitam) | light (Layar Awal Putih)
  printer_status TEXT NOT NULL DEFAULT 'online', -- online | offline | paused | error
  printer_message TEXT,
  paper_sheets INTEGER NOT NULL DEFAULT 500,
  paper_capacity INTEGER NOT NULL DEFAULT 500,
  ink_black_pct REAL NOT NULL DEFAULT 100,
  ink_color_pct REAL NOT NULL DEFAULT 100,
  active INTEGER NOT NULL DEFAULT 1,
  last_heartbeat TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customers (
  phone TEXT PRIMARY KEY,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  blocked INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  kiosk_id INTEGER NOT NULL REFERENCES kiosks(id),
  phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting_upload', -- waiting_upload | uploaded | ordered | completed | cancelled | expired
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  short_code TEXT NOT NULL,           -- LQ, PR (inisial untuk label halaman)
  stored_path TEXT,
  preview_path TEXT,                  -- PDF hasil konversi (untuk DOCX) atau file asli
  mime TEXT NOT NULL,
  kind TEXT NOT NULL,                 -- pdf | docx | image
  size INTEGER NOT NULL,
  pages INTEGER NOT NULL,
  submitted INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,                -- PR-0128
  print_job_id TEXT NOT NULL,         -- JOB-xxxxxx
  session_id TEXT REFERENCES sessions(id),
  kiosk_id INTEGER NOT NULL REFERENCES kiosks(id),
  phone TEXT NOT NULL,
  file_names TEXT NOT NULL DEFAULT '',
  selection TEXT NOT NULL DEFAULT '[]', -- JSON [{docId,page,mode}]
  bw_pages INTEGER NOT NULL DEFAULT 0,
  color_pages INTEGER NOT NULL DEFAULT 0,
  skipped_pages INTEGER NOT NULL DEFAULT 0,
  price_bw INTEGER NOT NULL,
  price_color INTEGER NOT NULL,
  subtotal INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  promo_name TEXT,
  service_fee INTEGER NOT NULL,
  total INTEGER NOT NULL,
  status TEXT NOT NULL,               -- pending_payment | paid | printing | printed | print_paused | print_failed | expired | cancelled
  payment_method TEXT,                -- QRIS
  payment_channel TEXT,               -- GoPay, DANA, ...
  payment_ref TEXT,
  qr_string TEXT,
  pages_printed INTEGER NOT NULL DEFAULT 0,
  failure_reason TEXT,
  receipt_sent INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  paid_at TEXT,
  printed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS promos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  applies_to TEXT NOT NULL,           -- bw | color | all
  discount_type TEXT NOT NULL,        -- percent | per_page
  discount_value INTEGER NOT NULL,
  days TEXT NOT NULL DEFAULT '1,2,3,4,5,6,0', -- hari aktif (0=Minggu)
  start_time TEXT,                    -- HH:MM
  end_time TEXT,
  start_date TEXT,                    -- YYYY-MM-DD
  end_date TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tariff_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  change TEXT NOT NULL,
  changed_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL,                 -- super_admin | operator
  kiosk_scope TEXT NOT NULL DEFAULT 'all',
  password_hash TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  last_login TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,                 -- printer | order | payment
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  order_id TEXT,
  kiosk_id INTEGER,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS message_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`);

type Param = SQLInputValue | boolean | undefined;
const norm = (params: Param[]): SQLInputValue[] =>
  params.map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p === undefined ? null : p));

export function one<T>(sql: string, ...params: Param[]): T | undefined {
  return db.prepare(sql).get(...norm(params)) as T | undefined;
}
export function all<T>(sql: string, ...params: Param[]): T[] {
  return db.prepare(sql).all(...norm(params)) as T[];
}
export function run(sql: string, ...params: Param[]) {
  return db.prepare(sql).run(...norm(params));
}
export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function getSetting<T>(key: string, fallback: T): T {
  const row = one<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row ? (JSON.parse(row.value) as T) : fallback;
}
export function setSetting(key: string, value: unknown) {
  run(
    'INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value),
  );
}

export const nowIso = () => new Date().toISOString();
