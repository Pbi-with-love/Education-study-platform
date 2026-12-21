import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPool } from '../src/db.ts';
import { config } from '../src/config.ts';

const pool = createPool(config.databaseUrl, config.nodeEnv === 'production');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const schemaPath = path.resolve(__dirname, '..', process.argv[2] ?? 'schema.sql');

async function main() {
  const sql = await fs.readFile(schemaPath, 'utf8');
  await pool.query(sql);
  console.log('Schema applied successfully.');
}

main()
  .catch((error) => {
    console.error('Failed to apply schema.');
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
