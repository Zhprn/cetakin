# Cetakin — Self Printing Kiosk

Monorepo TypeScript untuk layanan cetak mandiri **Cetakin**:

| Bagian | Teknologi | Isi |
| --- | --- | --- |
| `server/` | Node.js 22 · Express · Socket.IO · SQLite (`node:sqlite`) | API kiosk, upload HP, QRIS, antrean printer, dashboard admin |
| `web/` | React 18 · Vite · Tailwind CSS 4 · TSX | Layar kiosk (1440×810), halaman HP pelanggan, dashboard admin |

## Menjalankan

Butuh **Node.js ≥ 22.13** (memakai SQLite bawaan Node).

```bash
npm install
cp server/.env.example server/.env   # opsional, semua punya nilai default
npm run dev                           # API :4000 + web :5173
```

Buka http://localhost:5173:

- **Layar kiosk**: `/kiosk/CTK-A01` (layar awal hitam), `/kiosk/CTK-B01` (putih), `/kiosk/CTK-C01`
- **Dashboard admin**: `/admin`. Akun awal:
  - `owner@cetakin.id` / `admin12345` (super admin)
  - `rina@cetakin.id` / `operator123` (operator)
- Data demo (±270 transaksi, 15 pelanggan) dibuat otomatis saat database pertama kali dibuat.
  Reset dengan `npm run seed`, atau `npm run seed -- --empty` tanpa transaksi demo.

> **Uji dari HP sungguhan:** set `PUBLIC_URL=http://<IP-laptop>:5173` di `server/.env`, supaya QR di kiosk
> mengarah ke alamat yang bisa dibuka HP di jaringan yang sama.

Produksi: `npm run build && npm start`. Server menyajikan `web/dist` dan API di port yang sama.

## Alur pelanggan (sesuai Figma & flowchart)

1. **Layar Awal** → *Mulai Cetak*
2. **No HP**: keypad sentuh; nomor yang diblokir admin ditolak
3. **QR Upload**: kiosk menampilkan QR sesi (berlaku 5 menit, bisa diperbarui). HP scan → `/k/:token`
   → pilih file (PDF/DOCX/JPG/PNG, maks 20 MB) → **Kirim ke Kiosk**
   - Server memvalidasi *magic bytes*, menolak PDF terenkripsi/berisi JavaScript/lampiran dan DOCX bermacro,
     lalu menghitung halaman (PDF via pdf-lib; DOCX dikonversi ke PDF bila LibreOffice terpasang, bila tidak dari metadata)
4. **Pilih cetak**: thumbnail per halaman (pdf.js), B/W / Warna / Tidak dicetak, mode *Semua B/W*, *Semua Warna*, *Per Halaman*.
   Total dihitung server (tarif, promo, biaya layanan, minimum, pembulatan)
5. **Bayar**: Order ID `PR-xxxx` + Print Job ID, QRIS berlaku 10 menit; kedaluwarsa → *Buat QRIS baru*
6. **Cetak**: setelah lunas, struk dikirim ke WhatsApp, sistem memeriksa kesiapan printer lalu mencetak dengan
   progres real-time (kiosk, HP, dan dashboard). Selesai → notifikasi WA, file dihapus sesuai retensi,
   kiosk kembali ke layar awal dalam 15 detik.
   - Printer tidak siap → order **tertunda** + notifikasi dashboard; otomatis dilanjutkan saat printer online lagi
   - Gagal di tengah (kertas/tinta habis) → **gagal cetak**; admin bisa *Cetak Ulang* (sisa halaman), mengalihkan ke kiosk lain, atau mencatat kompensasi

## Dashboard admin

- **Dashboard**: pendapatan, transaksi, halaman, pelanggan unik (harian/mingguan/bulanan, perbandingan periode sebelumnya),
  grafik pendapatan, status printer (kertas/tinta), progres cetak per unit, export Excel
- **Transaksi**: filter (cari, tanggal, kiosk, status, jenis, metode), paginasi, detail, cetak ulang, kirim ulang struk, export Excel/PDF
- **Database Pelanggan**: segmen (setia/aktif/baru/tidak aktif), preferensi B/W vs warna, detail, catatan admin, blokir nomor, export
- **Tarif** *(super admin)*: harga B/W & warna, aktif/nonaktif, biaya layanan, minimum, pembulatan, tarif terjadwal,
  promo jam/tanggal tertentu, simulasi harga, riwayat perubahan
- **Pengaturan** *(super admin)*: user admin & role, tambah/ubah kiosk, isi kertas/tinta, jeda/recovery printer
- Pencarian global & notifikasi real-time di topbar

## Integrasi (lihat `server/.env.example`)

| Variabel | Pilihan |
| --- | --- |
| `PAYMENT_PROVIDER` | `mock` (QR membuka halaman simulasi `/pay/:orderId`) · `midtrans` (QRIS Core API + webhook `POST /api/payments/midtrans/notification`) |
| `WHATSAPP_PROVIDER` | `console` (dicetak di log server) · `fonnte` |
| `PRINTER_MODE` | `mock` (simulasi, mengurangi kertas/tinta) · `cups` (mini-PC Linux, kirim job via `lp`; isi lokasi kiosk dengan `cups:NamaPrinter`) |
| `RETENTION_MINUTES` | menit sebelum file dihapus setelah tercetak (default 0) |

## Struktur

```
server/src
  index.ts            bootstrap Express + Socket.IO + sweeper
  db.ts, seed.ts      skema SQLite & data awal
  lib/                pricing, validasi file, util
  services/           orders (alur inti), payment, printer, whatsapp
  routes/             kiosk, mobile (upload HP), payment, admin/*
web/src
  pages/kiosk/        Layar Awal, No HP, QR Upload, Pilih cetak, Bayar, Cetak
  pages/mobile/       Upload dokumen, Dokumen Terkirim, Pembayaran diterima, simulator QRIS
  pages/admin/        Dashboard, Transaksi, Pelanggan, Tarif, Pengaturan, Login
  components/         Logo, PageThumb (pdf.js), UI kit
```
