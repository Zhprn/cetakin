export type PrintMode = 'bw' | 'color' | 'skip';

export interface KioskRow {
  id: number;
  code: string;
  letter: string;
  name: string;
  location: string;
  theme: 'dark' | 'light';
  printer_status: 'online' | 'offline' | 'paused' | 'error';
  printer_message: string | null;
  paper_sheets: number;
  paper_capacity: number;
  ink_black_pct: number;
  ink_color_pct: number;
  active: number;
  device_key_hash: string | null;
  last_heartbeat: string | null;
  created_at: string;
}

export interface SessionRow {
  id: string;
  token: string;
  kiosk_id: number;
  phone: string;
  status: 'waiting_upload' | 'uploaded' | 'ordered' | 'completed' | 'cancelled' | 'expired';
  created_at: string;
  expires_at: string;
}

export interface DocumentRow {
  id: string;
  session_id: string;
  original_name: string;
  short_code: string;
  stored_path: string | null;
  preview_path: string | null;
  mime: string;
  kind: 'pdf' | 'docx' | 'image';
  size: number;
  pages: number;
  submitted: number;
  deleted: number;
  created_at: string;
}

export type OrderStatus =
  | 'pending_payment'
  | 'paid'
  | 'printing'
  | 'printed'
  | 'print_paused'
  | 'print_failed'
  | 'expired'
  | 'cancelled';

export interface PageSelection {
  docId: string;
  page: number; // 1-based
  mode: PrintMode;
}

export interface OrderRow {
  id: string;
  print_job_id: string;
  session_id: string | null;
  kiosk_id: number;
  phone: string;
  file_names: string;
  selection: PageSelection[];
  bw_pages: number;
  color_pages: number;
  skipped_pages: number;
  price_bw: number;
  price_color: number;
  subtotal: number;
  discount: number;
  promo_name: string | null;
  service_fee: number;
  total: number;
  status: OrderStatus;
  payment_method: string | null;
  payment_channel: string | null;
  payment_ref: string | null;
  qr_string: string | null;
  pages_printed: number;
  failure_reason: string | null;
  receipt_sent: number;
  created_at: string;
  expires_at: string | null;
  paid_at: string | null;
  printed_at: string | null;
}

export interface TariffSettings {
  bw: { price: number; active: boolean; description: string };
  color: { price: number; active: boolean; description: string };
  serviceFee: number;
  minTransaction: number;
  rounding: 0 | 100 | 500 | 1000;
  appliesTo: 'all' | number[];
  effectiveFrom: string | null;
}

export interface PromoRow {
  id: number;
  name: string;
  applies_to: 'bw' | 'color' | 'all';
  discount_type: 'percent' | 'per_page';
  discount_value: number;
  days: string;
  start_time: string | null;
  end_time: string | null;
  start_date: string | null;
  end_date: string | null;
  enabled: number;
  created_at: string;
}

export interface AdminUserRow {
  id: number;
  name: string;
  email: string;
  phone: string;
  role: 'super_admin' | 'operator';
  kiosk_scope: string;
  password_hash: string;
  must_change_password: number;
  token_version: number;
  failed_logins: number;
  locked_until: string | null;
  active: number;
  last_login: string | null;
  created_at: string;
}

export interface CustomerRow {
  phone: string;
  first_seen: string;
  last_seen: string;
  note: string;
  blocked: number;
}
