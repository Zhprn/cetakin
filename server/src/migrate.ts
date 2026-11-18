import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { config } from './config.js';

const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');

/**
 * Menjalankan file SQL di server/migrations secara berurutan, sekali saja per file.
 * Memakai DIRECT_URL (session pooler, port 5432) karena DDL & advisory lock tidak cocok dengan transaction pooler.
 */
export async function migrate(log = console.log) {
  const client = new pg.Client({ connectionString: config.directUrl, ssl: config.databaseSsl ? { rejectUnauthorized: false } : false });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock(727274)'); // cegah dua proses migrasi bersamaan
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const done = new Set((await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
    let applied = 0;
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        log(`  ✔ ${file}`);
        applied++;
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`Migrasi ${file} gagal: ${(e as Error).message}`);
      }
    }
    log(applied ? `✔ ${applied} migrasi diterapkan` : '✔ Database sudah versi terbaru');
  } finally {
    await client.query('SELECT pg_advisory_unlock(727274)').catch(() => {});
    await client.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  migrate()
    .then(() => process.exit(0))
    .catch((e) => {
      console.error('✖', e.message);
      process.exit(1);
    });
}
