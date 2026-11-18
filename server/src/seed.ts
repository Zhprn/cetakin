import bcrypt from 'bcryptjs';
import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { one, pool, run, setSetting, tx } from './db.js';
import { DEFAULT_TARIFF } from './lib/pricing.js';
import { hashKioskKey, newKioskKey } from './lib/security.js';
import { newPrintJobId, randomToken } from './lib/util.js';
import { migrate } from './migrate.js';

/**
 * Isi data awal: super admin (dari .env), 3 kiosk + kunci perangkat, tarif, promo,
 * dan (opsional) data demo transaksi & pelanggan.
 * Password & kunci yang dibuat acak hanya dicetak SEKALI di terminal — simpan di tempat aman.
 */
export async function seed(opts: { demo: boolean; reset: boolean }) {
  if (opts.reset) {
    await run(`TRUNCATE notifications, message_log, audit_log, orders, documents, sessions, customers, promos,
      tariff_history, admin_users, kiosks, settings RESTART IDENTITY CASCADE`);
    await run("SELECT setval('order_seq', 1, false)");
  } else if (await one('SELECT id FROM kiosks LIMIT 1')) {
    console.log('ℹ Database sudah berisi data. Jalankan `npm run db:seed -- --reset` untuk mengosongkan & mengisi ulang.');
    return;
  }

  const secrets: string[] = [];
  await tx(async () => {
    // ---------------- Kiosk + kunci perangkat
    const kiosks = [
      ['CTK-A01', 'A', 'Kiosk A · Lt. 1', 'Lantai 1', 'dark', 410, 64, 41],
      ['CTK-B01', 'B', 'Kiosk B · Lt. 2', 'Lantai 2', 'light', 90, 80, 72],
      ['CTK-C01', 'C', 'Kiosk C · Lobby', 'Lobby', 'dark', 480, 90, 88],
    ] as const;
    for (const [code, letter, name, location, theme, paper, black, color] of kiosks) {
      const key = newKioskKey();
      await run(
        `INSERT INTO kiosks(code, letter, name, location, theme, paper_sheets, paper_capacity, ink_black_pct, ink_color_pct, device_key_hash)
         VALUES (?, ?, ?, ?, ?, ?, 500, ?, ?, ?)`,
        code, letter, name, location, theme, paper, black, color, hashKioskKey(key),
      );
      secrets.push(`  Kiosk ${code}: ${config.publicUrl}/kiosk/${code}#key=${key}`);
    }

    // ---------------- Admin
    const email = config.seedAdmin.email ?? 'owner@cetakin.id';
    const generated = !config.seedAdmin.password;
    const password = config.seedAdmin.password ?? `Ck-${randomToken(12)}9a`;
    await run(
      "INSERT INTO admin_users(name, email, role, password_hash, must_change_password) VALUES (?, ?, 'super_admin', ?, ?)",
      config.seedAdmin.name,
      email.toLowerCase(),
      await bcrypt.hash(password, 12),
      generated,
    );
    secrets.push(`  Super admin: ${email} / ${generated ? password + '  (acak, wajib diganti saat login pertama)' : '(password dari SEED_ADMIN_PASSWORD)'}`);

    if (opts.demo) {
      for (const [name, mail, active] of [['Rina', 'rina@cetakin.id', 1], ['Budi', 'budi@cetakin.id', 0]] as const) {
        const pw = `Op-${randomToken(9)}7x`;
        await run(
          "INSERT INTO admin_users(name, email, role, password_hash, must_change_password, active) VALUES (?, ?, 'operator', ?, 1, ?)",
          name, mail, await bcrypt.hash(pw, 12), active,
        );
        secrets.push(`  Operator: ${mail} / ${pw}${active ? '' : '  (nonaktif)'}`);
      }
    }

    // ---------------- Tarif & promo
    await setSetting('tariff', { ...DEFAULT_TARIFF, effectiveFrom: new Date().toISOString() });
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    await run(
      "INSERT INTO promos(name, applies_to, discount_type, discount_value, days, start_time, end_time, enabled) VALUES ('Happy hour pagi','bw','percent',20,'1,2,3,4,5','07:00','09:00',1)",
    );
    await run(
      "INSERT INTO promos(name, applies_to, discount_type, discount_value, days, start_date, end_date, enabled) VALUES ('Promo mahasiswa','all','per_page',200,'',?,?,0)",
      `${ym}-01`, `${ym}-${lastDay}`,
    );
    const ago = (d: number) => new Date(Date.now() - d * 86400000).toISOString();
    await run("INSERT INTO tariff_history(created_at, change, changed_by) VALUES (?, 'B/W A4 400 → 500', 'Super admin')", ago(17));
    await run("INSERT INTO tariff_history(created_at, change, changed_by) VALUES (?, 'Warna A4 1.200 → 1.500', 'Super admin')", ago(34));

    if (opts.demo) await seedDemoTransactions();
  });

  console.log('\n✔ Seed selesai. SIMPAN informasi berikut (tidak akan ditampilkan lagi):');
  console.log(secrets.join('\n'));
  console.log('  Buka link kiosk di layar sentuh untuk memasangkan perangkat (kunci disimpan di browser kiosk).\n');
}

async function seedDemoTransactions() {
  const phones = [
    '081234564471', '085712341902', '081398877750', '087812342210', '082155553318', '081911112345', '085600009876', '089612344321',
    '081277776655', '085233334444', '081599998888', '087711223344', '082233445566', '081366778899', '085899001122',
  ];
  const files = ['Laporan_Q3.pdf', 'Proposal.docx', 'Brosur.pdf', 'Skripsi_Bab1.pdf', 'Tiket.pdf', 'KTP.jpg', 'CV_2026.pdf', 'Tugas_Kalkulus.docx', 'Invoice.pdf', 'Foto.png'];
  const channels = ['GoPay', 'OVO', 'DANA', 'BCA', 'Mandiri', 'ShopeePay'];
  let rnd = 42;
  const rand = () => (rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rand() * a.length)];

  type Row = (string | number | null)[];
  const rows: Row[] = [];
  const firstSeen = new Map<string, string>();
  const lastSeen = new Map<string, string>();
  let seq = 0;

  for (let day = 40; day >= 0; day--) {
    const count = day === 0 ? 14 : 3 + Math.floor(rand() * 8);
    for (let i = 0; i < count; i++) {
      const d = new Date();
      d.setDate(d.getDate() - day);
      d.setHours(8 + Math.floor(rand() * 11), Math.floor(rand() * 60), 0, 0);
      if (d > new Date()) d.setTime(Date.now() - Math.floor(rand() * 3600_000));
      const phone = day < 2 && i === 0 ? phones[0] : pick(phones);
      const mode = rand();
      const bw = mode < 0.6 ? 1 + Math.floor(rand() * 25) : mode < 0.8 ? 0 : 1 + Math.floor(rand() * 15);
      const color = mode < 0.6 ? 0 : 1 + Math.floor(rand() * 10);
      const subtotal = bw * 500 + color * 1500;
      const total = Math.max(2000, Math.round((subtotal + 1000) / 500) * 500);
      const r = rand();
      const status = r < 0.86 ? 'printed' : r < 0.93 ? 'pending_payment' : r < 0.97 ? 'expired' : 'print_failed';
      const iso = d.toISOString();
      const paid = status === 'printed' || status === 'print_failed';
      // pending lama dianggap kedaluwarsa agar data konsisten
      const st = status === 'pending_payment' && day > 0 ? 'expired' : status;
      rows.push([
        `PR-${String(++seq).padStart(4, '0')}`, newPrintJobId(), 1 + Math.floor(rand() * 3), phone,
        rand() < 0.3 ? `${pick(files)}, ${pick(files)}` : pick(files), bw, color, subtotal, total, st,
        paid ? pick(channels) : null, `TRX-${randomToken(9)}`,
        st === 'printed' ? bw + color : st === 'print_failed' ? Math.floor((bw + color) / 2) : 0,
        st === 'print_failed' ? 'Paper jam' : null, iso, new Date(d.getTime() + 600_000).toISOString(),
        paid ? new Date(d.getTime() + 60_000).toISOString() : null, st === 'printed' ? new Date(d.getTime() + 120_000).toISOString() : null,
      ]);
      if (paid) {
        if (!firstSeen.has(phone) || iso < firstSeen.get(phone)!) firstSeen.set(phone, iso);
        if (!lastSeen.has(phone) || iso > lastSeen.get(phone)!) lastSeen.set(phone, iso);
      }
    }
  }

  // Insert bertahap (multi-row) agar cepat ke database remote
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    const values = chunk.map(() => `(?, ?, ?, ?, ?, '[]', ?, ?, 0, 500, 1500, ?, 0, 1000, ?, ?, 'QRIS', ?, ?, ?, ?, 1, ?, ?, ?, ?)`).join(',');
    await run(
      `INSERT INTO orders(id, print_job_id, kiosk_id, phone, file_names, selection, bw_pages, color_pages, skipped_pages, price_bw, price_color,
         subtotal, discount, service_fee, total, status, payment_method, payment_channel, payment_ref, pages_printed, failure_reason,
         receipt_sent, created_at, expires_at, paid_at, printed_at) VALUES ${values}`,
      ...chunk.flat(),
    );
  }
  await run("SELECT setval('order_seq', ?)", seq);

  for (const [phone, first] of firstSeen) {
    await run('INSERT INTO customers(phone, first_seen, last_seen) VALUES (?, ?, ?) ON CONFLICT (phone) DO NOTHING', phone, first, lastSeen.get(phone)!);
  }
  await run("UPDATE customers SET note = 'Sering cetak laporan kantor, minta struk via WA.' WHERE phone = '081234564471'");
  console.log(`  + ${rows.length} transaksi demo, ${firstSeen.size} pelanggan`);
}

// npm run db:seed [-- --reset] [-- --empty]
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const reset = process.argv.includes('--reset');
  const demo = !process.argv.includes('--empty');
  migrate(() => {})
    .then(() => seed({ demo, reset }))
    .then(() => pool.end())
    .then(() => process.exit(0))
    .catch((e) => {
      console.error('✖ Seed gagal:', e.message);
      process.exit(1);
    });
}
