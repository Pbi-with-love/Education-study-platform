import pg from 'pg';
export function createPool(connectionString: string, production: boolean) {
  const pool = new pg.Pool({ connectionString, ssl: production ? { rejectUnauthorized: false } : undefined });
  // An idle client also reports through the pool, and a fatal error can precede a socket error.
  const lost = new WeakSet<pg.PoolClient>();
  function reportLoss(client: pg.PoolClient) {
    if (lost.has(client)) return;
    lost.add(client);
    console.error('[postgres] Connection lost');
  }
  pool.on('connect', (client) => client.on('error', () => reportLoss(client)));
  pool.on('error', (_, client) => reportLoss(client));
  return pool;
}
export type Database = Pick<pg.Pool, 'query'>;
export function transactional<T>(pool: pg.Pool, methods: (db: Database) => T) {
  return {
    ...methods(pool),
    within: methods,
    async transaction<R>(work: (repo: T, tx: Database) => Promise<R>) {
      const client = await pool.connect();
      let releaseError: Error | undefined;
      try {
        await client.query('BEGIN');
        const result = await work(methods(client), client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          releaseError = rollbackError instanceof Error ? rollbackError : new Error('Rollback failed');
        }
        throw error;
      } finally {
        client.release(releaseError);
      }
    },
  };
}
export type { Pool } from 'pg';
export async function probe(db: Database) {
  const result = await db.query<{ database: string; time: Date }>(
    'select current_database() as database, now() as time',
  );
  return result.rows[0];
}
