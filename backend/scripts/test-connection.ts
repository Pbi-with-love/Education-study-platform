import { createPool } from '../src/platform/db.ts';
import { config } from '../src/platform/config.ts';

const pool = createPool(config.databaseUrl, config.nodeEnv === 'production');

async function main() {
  const result = await pool.query(
    'select current_database() as database, current_user as db_user, now() as now',
  );
  console.log(JSON.stringify(result.rows[0], null, 2));
}

main()
  .catch((error) => {
    console.error('Database connection failed.');
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
