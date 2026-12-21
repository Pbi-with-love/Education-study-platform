import type { Database } from '../db.ts';
export function createHealthRepository(db: Database) {
  return {
    async probe() {
      const result = await db.query<{ database: string; time: Date }>(
        'select current_database() as database, now() as time',
      );
      return result.rows[0];
    },
  };
}
