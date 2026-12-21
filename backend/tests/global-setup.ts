import pg from 'pg';
import { createClient } from 'redis';
import { readFile } from 'node:fs/promises';
import { databaseUrl, redisUrl } from './helpers/env.ts';
export default async function setup() {
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    await db.query(await readFile(new URL('../schema.sql', import.meta.url), 'utf8'));
    const { rows } = await db.query(
      "SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='public'",
    );
    await db.query('TRUNCATE ' + rows.map((r) => r.name).join(', '));
  } finally {
    await db.end();
  }
  const redis = createClient({ url: redisUrl });
  await redis.connect();
  try {
    await redis.flushDb();
  } finally {
    await redis.quit();
  }
}
