import pg from 'pg';
export function createPool(connectionString: string, production: boolean, logger?: import('./logger.ts').Logger) {
  // A query that waits for a connection for ever stops the whole server; an error ends the one request.
  const pool = new pg.Pool({ connectionString, ssl: production ? { rejectUnauthorized: false } : undefined,
    connectionTimeoutMillis: 10_000 });
  // An idle client also reports through the pool, and a fatal error can precede a socket error.
  const lost = new WeakSet<pg.PoolClient>();
  function reportLoss(client: pg.PoolClient) {
    if (lost.has(client)) return;
    lost.add(client);
    if (logger) logger.error('[postgres] Connection lost');
    else process.stderr.write('[postgres] Connection lost\n');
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
    'select current_database() as database, clock_timestamp() as time',
  );
  return result.rows[0];
}

/** A concurrent write got in the way: the whole transaction may be run again. */
export class Conflict extends Error {}
export const isConflict = (error: unknown) => error instanceof Conflict
  // deadlock, or a referenced row that vanished while we waited
  || (!!error && typeof error === 'object' && 'code' in error && (error.code === '40P01' || error.code === '23503'));
