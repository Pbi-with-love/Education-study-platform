import { expect, test } from 'vitest';
import { createPool } from '../../src/platform/db.ts';

test('a pool gives up after 10 seconds instead of waiting for ever', async () => {
  const pool = createPool('postgres://127.0.0.1/test', false);
  expect(pool.options.connectionTimeoutMillis).toBe(10_000);
  await pool.end();
});

test.each([true, false])('pool SSL default for production=%s', async (production) => {
  const pool = createPool('postgres://127.0.0.1/test', production);
  try {
    if (production) expect(pool.options.ssl).toEqual({ rejectUnauthorized: false });
    else expect(pool.options.ssl).toBeFalsy();
  } finally {
    await pool.end();
  }
});
