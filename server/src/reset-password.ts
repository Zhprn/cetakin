import bcrypt from 'bcryptjs';
import { pathToFileURL } from 'node:url';
import { one, pool, run } from './db.js';
import { randomToken } from './lib/util.js';

/**
 * Reset password admin dari terminal (untuk lupa password / akun terkunci).
 *   npm run admin:reset-password -- owner@cetakin.id
 * Password sementara acak dicetak sekali; wajib diganti saat login. Semua sesi login lama dicabut.
 */
async function main() {
  const email = (process.argv[2] ?? '').trim().toLowerCase();
  if (!email) throw new Error('Pakai: npm run admin:reset-password -- <email>');
  const u = await one<{ id: number; name: string }>('SELECT id, name FROM admin_users WHERE lower(email) = ?', email);
  if (!u) throw new Error(`User ${email} tidak ditemukan`);
  const password = `Ck-${randomToken(12)}9a`;
  await run(
    `UPDATE admin_users SET password_hash = ?, must_change_password = 1, failed_logins = 0, locked_until = NULL,
       active = 1, token_version = token_version + 1 WHERE id = ?`,
    await bcrypt.hash(password, 12),
    u.id,
  );
  await run("INSERT INTO audit_log(admin_email, action, target) VALUES ('cli', 'password_reset_cli', ?)", email);
  console.log(`\n✔ Password ${u.name} (${email}) direset.`);
  console.log(`  Password sementara: ${password}`);
  console.log('  Wajib diganti saat login. Simpan di tempat aman.\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main()
    .then(() => pool.end())
    .then(() => process.exit(0))
    .catch((e) => {
      console.error('✖', e.message);
      process.exit(1);
    });
}
