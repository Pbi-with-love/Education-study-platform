import type { HallPreferenceRow } from '../policies/hallPreferences.ts';
import type { Database } from '../../../platform/db.ts';

export function hallPreferenceQueries(db: Database) {
  return {
    async seatedAppearances(ids: string[]) {
      return (await db.query<{ user_id: string; catalog_version: number; appearance: unknown; appearance_revision: string }>(
        `SELECT user_id,catalog_version,appearance,appearance_revision
         FROM hall_preferences WHERE user_id=ANY($1)`, [ids])).rows;
    },
    async hallPreferences(userId: string): Promise<HallPreferenceRow> {
      const { rows } = await db.query<Omit<HallPreferenceRow, 'appearanceRevision'> & {
        appearanceRevision: string;
      }>(`SELECT catalog_version AS "catalogVersion",
          appearance, appearance_revision AS "appearanceRevision"
        FROM hall_preferences WHERE user_id = $1`, [userId]);
      const row = rows[0];
      return row ? {
        ...row,
        appearanceRevision: Number(row.appearanceRevision),
      } : { catalogVersion: 1, appearance: null, appearanceRevision: 0 };
    },
    async saveHallPreferences(userId: string, row: HallPreferenceRow) {
      await db.query(`INSERT INTO hall_preferences
          (user_id, catalog_version, appearance, appearance_revision)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (user_id) DO UPDATE SET catalog_version = EXCLUDED.catalog_version,
          appearance = EXCLUDED.appearance, appearance_revision = EXCLUDED.appearance_revision`,
      [userId, row.catalogVersion,
        row.appearance === null ? null : JSON.stringify(row.appearance), row.appearanceRevision]);
    },
  };
}
