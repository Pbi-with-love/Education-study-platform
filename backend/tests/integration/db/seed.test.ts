import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { db } from '../../helpers/fixtures.ts';

test('seed runs twice on plain local Postgres and stores messages_50', async () => {
  for (let i = 0; i < 2; i++) {
    const run = spawnSync(process.execPath, ['scripts/seed.ts'], {
      env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL, NODE_ENV: 'test' },
      encoding: 'utf8',
    });
    expect(run.status, run.stderr).toBe(0);
  }
  const { rows } = await db.query("SELECT condition_type FROM achievements WHERE code='messages_50'");
  expect(rows).toEqual([{ condition_type: 'contributions' }]);
});
