import pg from 'pg';
export function createPool(connectionString: string, production: boolean) {
  const pool = new pg.Pool({ connectionString, ssl: production ? { rejectUnauthorized: false } : undefined });
  pool.on('error', () => console.error('[postgres] Idle connection lost'));
  return pool;
}
export type Database = Pick<pg.Pool, 'query'>;
export function transactional<T>(pool: pg.Pool, methods: (db: Database) => T) {
  return {
    ...methods(pool),
    within: methods,
    async transaction<R>(work: (repo: T, tx: Database) => Promise<R>) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await work(methods(client), client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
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
