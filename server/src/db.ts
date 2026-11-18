import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import pg from 'pg';
import { config } from './config.js';

fs.mkdirSync(config.uploadDir, { recursive: true });

// Kembalikan timestamptz sebagai string ISO dan bigint/numeric sebagai number
pg.types.setTypeParser(1184, (v) => new Date(v).toISOString()); // timestamptz
pg.types.setTypeParser(1114, (v) => new Date(v + 'Z').toISOString()); // timestamp
pg.types.setTypeParser(20, (v) => Number(v)); // int8 (COUNT, SUM)
pg.types.setTypeParser(1700, (v) => Number(v)); // numeric

const ssl = config.databaseSsl ? { rejectUnauthorized: false } : false;

/** Pool aplikasi: Supabase transaction pooler (port 6543). */
export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  ssl,
  max: config.databasePoolMax,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  // Timeout di sisi klien: parameter startup `statement_timeout` sering ditolak connection pooler
  query_timeout: 20_000,
});
pool.on('error', (e) => console.error('[db] koneksi idle error:', e.message));

type Param = string | number | boolean | null | undefined | Date;
const norm = (params: Param[]) => params.map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p === undefined ? null : p));

/** Ubah placeholder `?` menjadi `$1, $2, ...` (query di kode ini tidak memakai `?` literal). */
function toPg(sql: string) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

const txClient = new AsyncLocalStorage<pg.PoolClient>();

async function exec<T extends pg.QueryResultRow>(sql: string, params: Param[]) {
  const client = txClient.getStore() ?? pool;
  return client.query<T>(toPg(sql), norm(params));
}

export async function one<T extends object>(sql: string, ...params: Param[]): Promise<T | undefined> {
  return (await exec<T & pg.QueryResultRow>(sql, params)).rows[0];
}
export async function all<T extends object>(sql: string, ...params: Param[]): Promise<T[]> {
  return (await exec<T & pg.QueryResultRow>(sql, params)).rows;
}
export async function run(sql: string, ...params: Param[]) {
  const r = await exec(sql, params);
  return { changes: r.rowCount ?? 0, rows: r.rows as Record<string, unknown>[] };
}

/** Transaksi: semua query one/all/run di dalam fn otomatis memakai koneksi yang sama. */
export async function tx<T>(fn: () => Promise<T>): Promise<T> {
  if (txClient.getStore()) return fn();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await txClient.run(client, fn);
    await client.query('COMMIT');
    return r;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await one<{ value: T }>('SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : fallback;
}
export async function setSetting(key: string, value: unknown) {
  await run(
    'INSERT INTO settings(key, value) VALUES (?, ?::jsonb) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value),
  );
}

export const nowIso = () => new Date().toISOString();
