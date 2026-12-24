import { expect, test, vi } from 'vitest';
import { db } from '../../helpers/fixtures.ts';
import { setup } from '../../helpers/socket.ts';

const databaseNow = async () =>
  (await db.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0].now.getTime();

test('serverTime of the snapshot comes from the database clock', async () => {
  const { host, ids } = await setup(false);
  // The server runs in this process, so its clock is now years behind the database's.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2001-01-01T00:00:00Z') });
  try {
    const before = await databaseNow();
    const { data } = await host.timeout(5000).emitWithAck('room:join', ids);
    expect(data.serverTime).toBeGreaterThanOrEqual(before);
    expect(data.serverTime).toBeLessThanOrEqual(await databaseNow());
  } finally {
    vi.useRealTimers();
  }
});
