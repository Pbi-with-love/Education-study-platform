import pg from 'pg';
export function createPool(connectionString: string, production: boolean) {
  return new pg.Pool({ connectionString, ssl: production ? { rejectUnauthorized: false } : undefined });
}
export type Database = Pick<pg.Pool, 'query'>;
export function transactional<T>(pool: pg.Pool, methods: (db: Database) => T) {
  return {
    ...methods(pool),
    async transaction<R>(work: (repo: T) => Promise<R>) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await work(methods(client));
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
