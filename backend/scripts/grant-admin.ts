import { createPool } from '../src/platform/db.ts';
import { grantAdmin } from '../src/modules/admin/index.ts';
import { AppError } from '../src/platform/appError.ts';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  const { hostname, pathname } = new URL(url);
  process.stdout.write(hostname + ' ' + pathname.slice(1) + '\n');
  const email = process.argv[2]?.trim();
  if (!email) throw new Error('Missing email');
  const pool = createPool(url,false);
  try {
    await grantAdmin(pool,email);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const reason = error instanceof AppError ? error.code : process.env.DATABASE_URL ? 'Grant failed' : 'DATABASE_URL is required';
  process.stderr.write(reason+'\n');
  process.exitCode = 1;
});
