export type PrintMode = 'bw' | 'color' | 'skip';

export type OrderStatus =
  | 'pending_payment'
  | 'paid'
  | 'printing'
  | 'printed'
  | 'print_paused'
  | 'print_failed'
  | 'expired'
  | 'cancelled';

export interface Kiosk {
  id: number;
  code: string;
  letter: string;
  name: string;
  location: string;
  theme: 'dark' | 'light';
  printerStatus: 'online' | 'offline' | 'paused' | 'error';
  printerMessage: string | null;
  paperSheets: number;
  paperCapacity: number;
  paperPct: number;
  inkBlackPct: number;
  inkColorPct: number;
  active: boolean;
  paired: boolean;
  lastHeartbeat: string | null;
}

export interface TariffItem {
  price: number;
  active: boolean;
  description: string;
}

export interface Tariff {
  bw: TariffItem;
  color: TariffItem;
  serviceFee: number;
  minTransaction: number;
  rounding: 0 | 100 | 500 | 1000;
  appliesTo: 'all' | number[];
  effectiveFrom: string | null;
}

export interface KioskInfo {
  kiosk: Kiosk;
  tariff: Pick<Tariff, 'bw' | 'color' | 'serviceFee' | 'minTransaction' | 'rounding'>;
  maxFileSizeMb: number;
  qrisNmid: string;
}

export interface DocumentInfo {
  id: string;
  name: string;
  shortCode: string;
  kind: 'pdf' | 'docx' | 'image';
  mime: string;
  size: number;
  pages: number;
  hasPreview: boolean;
  submitted: boolean;
}

export interface Order {
  id: string;
  printJobId: string;
  sessionId: string | null;
  kiosk: { id: number; code: string; letter: string; name: string } | null;
  phone: string;
  phoneMasked: string;
  fileNames: string;
  bwPages: number;
  colorPages: number;
  skippedPages: number;
  totalPages: number;
  printType: 'B/W' | 'Warna' | 'Campuran';
  priceBw: number;
  priceColor: number;
  subtotal: number;
  discount: number;
  promoName: string | null;
  serviceFee: number;
  total: number;
  status: OrderStatus;
  statusLabel: string;
  paymentMethod: string | null;
  paymentChannel: string | null;
  paymentRef: string | null;
  qrString: string | null;
  pagesPrinted: number;
  failureReason: string | null;
  receiptSent: boolean;
  createdAt: string;
  expiresAt: string | null;
  paidAt: string | null;
  printedAt: string | null;
}

export interface Session {
  id: string;
  token: string;
  status: 'waiting_upload' | 'uploaded' | 'ordered' | 'completed' | 'cancelled' | 'expired';
  phoneMasked: string;
  kiosk: { code: string; name: string; letter: string };
  uploadUrl: string;
  shortUrl: string;
  createdAt: string;
  expiresAt: string;
  documents: DocumentInfo[];
  order: Order | null;
}

export interface Quote {
  bwPages: number;
  colorPages: number;
  priceBw: number;
  priceColor: number;
  bwAmount: number;
  colorAmount: number;
  subtotal: number;
  discount: number;
  promoName: string | null;
  serviceFee: number;
  total: number;
}

export interface PrintProgress {
  orderId: string;
  printed: number;
  total: number;
}

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  phone: string;
  role: 'super_admin' | 'operator';
  kioskScope: string;
  mustChangePassword: boolean;
  active: boolean;
  lastLogin: string | null;
  createdAt: string;
}

export interface Customer {
  phone: string;
  phoneMasked: string;
  transactions: number;
  pages: number;
  total: number;
  bwPages: number;
  colorPages: number;
  preference: string;
  firstSeen: string;
  lastSeen: string;
  segment: 'setia' | 'aktif' | 'tidak_aktif' | 'baru' | 'diblokir';
  segmentLabel: string;
  blocked: boolean;
  note: string;
  lastKioskId: number | null;
}

export interface Promo {
  id: number;
  name: string;
  appliesTo: 'bw' | 'color' | 'all';
  discountType: 'percent' | 'per_page';
  discountValue: number;
  days: number[];
  startTime: string | null;
  endTime: string | null;
  startDate: string | null;
  endDate: string | null;
  enabled: boolean;
  status: 'Aktif' | 'Terjadwal' | 'Berakhir' | 'Nonaktif';
}

export interface Notification {
  id: number;
  type: 'printer' | 'order' | 'payment';
  title: string;
  body: string;
  orderId?: string | null;
  read: boolean;
  createdAt: string;
}
