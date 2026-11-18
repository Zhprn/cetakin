-- Cetakin: skema awal (PostgreSQL / Supabase)

CREATE TABLE IF NOT EXISTS kiosks (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,                 -- CTK-A01
  letter TEXT NOT NULL,                      -- A
  name TEXT NOT NULL,                        -- Kiosk A · Lt. 1
  location TEXT NOT NULL DEFAULT '',
  theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light')),
  printer_status TEXT NOT NULL DEFAULT 'online' CHECK (printer_status IN ('online', 'offline', 'paused', 'error')),
  printer_message TEXT,
  paper_sheets INTEGER NOT NULL DEFAULT 500,
  paper_capacity INTEGER NOT NULL DEFAULT 500,
  ink_black_pct REAL NOT NULL DEFAULT 100,
  ink_color_pct REAL NOT NULL DEFAULT 100,
  active SMALLINT NOT NULL DEFAULT 1,
  device_key_hash TEXT,                      -- HMAC kunci perangkat kiosk (kunci asli tidak disimpan)
  last_heartbeat TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS customers (
  phone TEXT PRIMARY KEY,
  first_seen TIMESTAMPTZ NOT NULL,
  last_seen TIMESTAMPTZ NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  blocked SMALLINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  kiosk_id INTEGER NOT NULL REFERENCES kiosks(id),
  phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting_upload'
    CHECK (status IN ('waiting_upload', 'uploaded', 'ordered', 'completed', 'cancelled', 'expired')),
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status, expires_at);

CREATE TABLE IF NOT EXISTS documents (
  id UUID PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  short_code TEXT NOT NULL,
  stored_path TEXT,
  preview_path TEXT,
  mime TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('pdf', 'docx', 'image')),
  size INTEGER NOT NULL,
  pages INTEGER NOT NULL,
  submitted SMALLINT NOT NULL DEFAULT 0,
  deleted SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_documents_session ON documents(session_id);

CREATE SEQUENCE IF NOT EXISTS order_seq;

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,                       -- PR-0128
  print_job_id TEXT NOT NULL,
  session_id UUID REFERENCES sessions(id) ON DELETE SET NULL,
  kiosk_id INTEGER NOT NULL REFERENCES kiosks(id),
  phone TEXT NOT NULL,
  file_names TEXT NOT NULL DEFAULT '',
  selection JSONB NOT NULL DEFAULT '[]',
  bw_pages INTEGER NOT NULL DEFAULT 0,
  color_pages INTEGER NOT NULL DEFAULT 0,
  skipped_pages INTEGER NOT NULL DEFAULT 0,
  price_bw INTEGER NOT NULL,
  price_color INTEGER NOT NULL,
  subtotal INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  promo_name TEXT,
  service_fee INTEGER NOT NULL,
  total INTEGER NOT NULL CHECK (total >= 0),
  status TEXT NOT NULL CHECK (status IN
    ('pending_payment', 'paid', 'printing', 'printed', 'print_paused', 'print_failed', 'expired', 'cancelled')),
  payment_method TEXT,
  payment_channel TEXT,
  payment_ref TEXT,
  qr_string TEXT,
  pages_printed INTEGER NOT NULL DEFAULT 0,
  failure_reason TEXT,
  receipt_sent SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  printed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_session ON orders(session_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_payment_ref ON orders(payment_ref) WHERE payment_ref IS NOT NULL;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS promos (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  applies_to TEXT NOT NULL CHECK (applies_to IN ('bw', 'color', 'all')),
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'per_page')),
  discount_value INTEGER NOT NULL CHECK (discount_value > 0),
  days TEXT NOT NULL DEFAULT '1,2,3,4,5,6,0',
  start_time TEXT,
  end_time TEXT,
  start_date TEXT,
  end_date TEXT,
  enabled SMALLINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tariff_history (
  id SERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL,
  change TEXT NOT NULL,
  changed_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'operator')),
  kiosk_scope TEXT NOT NULL DEFAULT 'all',
  password_hash TEXT NOT NULL,
  must_change_password SMALLINT NOT NULL DEFAULT 0,
  token_version INTEGER NOT NULL DEFAULT 0,  -- naik saat logout / ganti password → token lama tidak berlaku
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  active SMALLINT NOT NULL DEFAULT 1,
  last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_email ON admin_users(lower(email));

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  order_id TEXT,
  kiosk_id INTEGER,
  read SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at DESC);

CREATE TABLE IF NOT EXISTS message_log (
  id SERIAL PRIMARY KEY,
  phone TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  admin_id INTEGER,
  admin_email TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail JSONB,
  ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
