# Cetakin — Self Printing Kiosk

Monorepo TypeScript untuk layanan cetak mandiri **Cetakin**:

| Bagian | Teknologi | Isi |
| --- | --- | --- |
| `server/` | Node.js 22 · Express · Socket.IO · PostgreSQL (Supabase) | API kiosk, upload HP, QRIS, antrean printer, dashboard admin |
| `web/` | React 18 · Vite · Tailwind CSS 4 · TSX | Layar kiosk (1440×810), halaman HP pelanggan, dashboard admin |

## Setup pertama kali

Butuh **Node.js ≥ 22.13**. Semua perintah dijalankan dari **folder root** (bukan dari `server/` atau `web/`).

```bash
npm install
```

1. **Isi password database** di `server/.env`: ganti `[YOUR-PASSWORD]` pada `DATABASE_URL` dan `DIRECT_URL`
   (Supabase → Project Settings → Database). Bila password mengandung `@ : / ? # %`, encode dulu, misalnya `@` → `%40`.
2. **Buat tabel + isi data awal:**
   ```bash
   npm run db:seed          # menjalankan migrasi lalu seed (kiosk, admin, tarif, promo, ±270 transaksi demo)
   ```
   Terminal mencetak **link pemasangan tiap kiosk** dan **password admin**. Ini hanya ditampilkan sekali, jadi simpan.
   - `npm run db:seed -- --empty`: tanpa transaksi demo
   - `npm run db:seed -- --reset`: **mengosongkan** semua data lalu mengisi ulang
   - `npm run db:migrate`: hanya menerapkan migrasi baru (`server/migrations/*.sql`)
3. **Jalankan:**
   ```bash
   npm run dev              # API :4000 + web :5173
   ```
4. Buka http://localhost:5173/admin, login dengan password dari langkah 2, lalu **ganti password** (wajib).
5. Buka link kiosk dari langkah 2 (`/kiosk/CTK-A01#key=...`) di browser layar kiosk. Kunci perangkat disimpan di browser
   tersebut. Kunci baru bisa dibuat kapan saja di **Pengaturan → Kiosk & printer → Pasangkan / Ganti kunci**.

> Uji dari HP: set `PUBLIC_URL=http://<IP-laptop>:5173` di `server/.env`, lalu restart.

> Uji printer sungguhan: set `PRINTER_MODE=windows` (PC Windows) atau `cups` (Linux) di `server/.env`, lalu
> `npm run printer:test -w server -- 3` (cetak 3 halaman uji ke printer default, progres tampil per halaman).
> Printer harus terpasang di komputer yang menjalankan server, jadi server di Railway tidak bisa mencetak ke printer USB kiosk.

## Keamanan

Semua rahasia ada di `server/.env` (di-`.gitignore`, tidak pernah dikirim ke browser). Server **menolak start** bila
konfigurasi wajib kosong atau lemah (mis. `JWT_SECRET` < 32 karakter, `[YOUR-PASSWORD]` belum diganti, mode pembayaran
simulasi di production).

| Lapisan | Perlindungan |
| --- | --- |
| Database Supabase | RLS aktif di semua tabel + hak `anon`/`authenticated` dicabut, sehingga REST/GraphQL API Supabase tidak bisa membaca data walau anon key bocor. Semua query memakai parameter (anti SQL injection). Koneksi SSL. |
| Login admin | bcrypt (cost 12), kebijakan password (≥12 karakter, huruf besar/kecil/angka), password sementara wajib diganti, akun terkunci 15 menit setelah 5× gagal, rate limit per IP, pesan error yang sama untuk email tak terdaftar |
| Sesi admin | JWT HS256 di **cookie httpOnly + SameSite=Strict** (+ `Secure` & prefix `__Host-` di production), tidak bisa dicuri lewat XSS. Logout / ganti password / ubah role langsung mencabut semua sesi (token version). Anti-CSRF dengan header wajib. |
| Hak akses | Super admin vs operator. Operator bisa dibatasi ke satu kiosk dan hanya melihat data kiosk itu. |
| Layar kiosk | Wajib **kunci perangkat** (256-bit, yang disimpan di DB hanya HMAC-nya). Tanpa kunci, endpoint kiosk, pratinjau dokumen, dan event realtime tidak bisa diakses. |
| HP pelanggan | Token sesi acak 192-bit dari QR, berlaku 5 menit. Nomor HP selalu disamarkan di respons publik. |
| Pembayaran | Mode simulasi butuh referensi rahasia dari QR dan **otomatis mati di production**. Webhook Midtrans diverifikasi signature SHA-512 (perbandingan waktu-konstan) + nominal dicek. Tandai lunas secara atomik (tidak bisa cetak dobel). |
| Upload | Validasi *magic bytes*, tolak PDF terenkripsi/berisi JavaScript/lampiran dan DOCX bermacro, batas ukuran/jumlah file/halaman, nama file disanitasi, file disimpan dengan nama acak, dihapus otomatis setelah dicetak. |
| HTTP | Helmet (CSP ketat, `frame-ancestors 'none'`, HSTS di production, nosniff, no-referrer), CORS hanya origin terdaftar, rate limit global/upload/pembayaran, batas ukuran body, `Cache-Control: no-store` untuk API, error tanpa stack trace. |
| Audit | Login (berhasil/gagal), ekspor data, ubah tarif, blokir nomor, cetak ulang, kunci kiosk, user. Bisa dilihat di Pengaturan → Log aktivitas. |
| Export | Proteksi formula injection di Excel. |

### Checklist production
- `NODE_ENV=production`, `PUBLIC_URL=https://domain-anda`, `TRUST_PROXY=1` bila di belakang Nginx/Cloudflare
- `PAYMENT_PROVIDER=midtrans` + `MIDTRANS_SERVER_KEY`, `WHATSAPP_PROVIDER=fonnte` + `FONNTE_TOKEN`
- Generate ulang `JWT_SECRET` & `KIOSK_KEY_PEPPER`: `openssl rand -base64 48`
- Jangan pernah commit `server/.env`. Bila sempat bocor, ganti password database di Supabase dan semua secret.

## Deploy ke Railway

Repo sudah berisi `Dockerfile` + `railway.json`. Railway otomatis build image (frontend + backend + LibreOffice)
dan menjalankan migrasi database saat start.

1. Push repo ke GitHub (pastikan `server/.env` & `server/.env.railway` tidak ikut, keduanya sudah di-`.gitignore`).
2. Railway → **New Project → Deploy from GitHub repo** → pilih repo ini. Region: **Southeast Asia (Singapore)**.
3. Service → **Variables → Raw Editor**: paste isi `server/.env.railway`, ganti `[YOUR-PASSWORD]`.
4. Service → **Attach Volume**, mount path **`/data`** (file upload pelanggan disimpan di sini).
5. Service → **Settings → Networking → Generate Domain**. Isi `PUBLIC_URL` dengan domain itu (https://…).
6. Isi database dari laptop (sekali saja): `npm run db:seed` (memakai `server/.env` lokal yang menunjuk Supabase yang sama).
7. Buka `https://<domain>/admin`, login, ganti password, lalu **Pengaturan → Kiosk & printer → Pasangkan** untuk membuat
   link kiosk dengan domain production.
8. Custom domain `cetakin.id`: Settings → Networking → **Custom Domain** → tambahkan CNAME yang diberikan Railway di DNS.
   Lalu ubah `PUBLIC_URL=https://cetakin.id` (bila lewat proxy Cloudflare: `TRUST_PROXY=2`, SSL mode **Full (strict)**).

> Jalankan **1 replika** saja: antrean cetak & koneksi realtime disimpan di memori proses.

## Alur pelanggan (sesuai Figma & flowchart)

1. **Layar Awal** → *Mulai Cetak* → 2. **No HP** (keypad; nomor diblokir ditolak)
3. **QR Upload**: HP scan → `/k/:token` → pilih PDF/DOCX/JPG/PNG (≤20 MB) → *Kirim ke Kiosk*
4. **Pilih cetak**: thumbnail per halaman, B/W / Warna / Tidak dicetak. Total dihitung server (tarif, promo, layanan, minimum, pembulatan)
5. **Bayar**: Order ID `PR-xxxx` + Print Job ID, QRIS 10 menit (kedaluwarsa → buat baru)
6. **Cetak**: struk WhatsApp → cek printer → cetak dengan progres real-time → file dihapus → kembali ke layar awal.
   Printer tidak siap → tertunda + notifikasi admin. Gagal di tengah → cetak ulang sisa halaman / alihkan kiosk / catat kompensasi.

## Struktur

```
server/
  migrations/         001_init.sql, 002_lockdown_supabase_api.sql
  src/
    index.ts          bootstrap Express + Helmet + rate limit + Socket.IO + sweeper
    config.ts         validasi .env (zod)
    db.ts             pool Postgres, transaksi, helper query
    migrate.ts, seed.ts
    lib/              pricing, validasi file, security (kunci kiosk, audit, CSRF), util
    middleware/auth   JWT cookie, role, scope kiosk
    services/         orders (alur inti), payment, printer, whatsapp
    routes/           kiosk, mobile, payment, admin/*
web/src
  pages/kiosk/        Pemasangan, Layar Awal, No HP, QR Upload, Pilih cetak, Bayar, Cetak
  pages/mobile/       Upload dokumen, Dokumen Terkirim, Pembayaran diterima, simulator QRIS
  pages/admin/        Dashboard, Transaksi, Pelanggan, Tarif, Pengaturan, Login, Ganti password
```
