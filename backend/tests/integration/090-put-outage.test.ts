import { expect, test, vi } from 'vitest';
import { hallPreferencesSchema, hallSyncResultSchema, type HallInvalidate } from '@nexus/contracts';
import type { Response } from 'supertest';
import type { Socket } from 'socket.io-client';
import { api, db, register } from '../helpers/fixtures.ts';
import { connect } from '../helpers/socket.ts';

const path = '/api/users/hall-';
const writes = {
  visibility: { value: 'public', expectedRevision: 1 },
  appearance: { catalogVersion: 1, expectedRevision: 0, appearance: {
    skin: 2, face: 'A', hair: 'Braids', top: 'Hoodie', topColor: 'sage',
    bottom: 'Wide', bottomColor: 'charcoal', acc: [],
  } },
};

async function sync(tab: Socket) {
  const result = await tab.timeout(2200).emitWithAck('hall:sync', { scopes: ['preferences'] });
  expect(result).toMatchObject({ ok: true });
  return hallSyncResultSchema.parse(result.data);
}

function invalidations(tab: Socket) {
  const received: HallInvalidate[] = [];
  tab.on('hall:invalidate', event => received.push(event));
  return received;
}

async function fixture() {
  const owner = await register(), other = await register();
  const seed = await api.put(path + 'visibility').set(owner.auth)
    .send({ value: 'private', expectedRevision: 0 }).expect(200);
  const initial = hallPreferencesSchema.parse(seed.body);
  const first = await connect(owner.token), second = await connect(owner.token), stranger = await connect(other.token);
  const ownerEvents = [invalidations(first), invalidations(second)], otherEvents = invalidations(stranger);
  const [before, , foreignBefore] = await Promise.all([sync(first), sync(second), sync(stranger)]);
  return { owner, first, second, stranger, initial, before, foreignBefore, ownerEvents, otherEvents };
}

const cases = (['visibility', 'appearance'] as const).flatMap(field => [
  { field, failure: 'account recheck' },
  { field, failure: 'current state read' },
] as const);

test.each(cases)('PUT $field clears only its owner subscriptions on $failure failure', async ({ field, failure }) => {
  const { owner, first, second, stranger, initial, before, foreignBefore, ownerEvents, otherEvents } = await fixture();
  const put = () => api.put(path + field).set(owner.auth).send(writes[field]);
  let response: Response;
  if (failure === 'account recheck') {
    const lock = await db.connect();
    let pending: Promise<Response> | undefined;
    try {
      await lock.query('BEGIN');
      const { rows: [{ pid }] } = await lock.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      await lock.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [owner.user.id]);
      pending = put().then(result => result);
      // The request can wait for this row lock only after its initial HTTP authentication.
      await vi.waitFor(async () => {
        const { rowCount } = await db.query(
          "SELECT pid FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)) AND query LIKE '%FOR NO KEY UPDATE%'",
          [pid],
        );
        expect(rowCount).toBe(1);
      }, { timeout: 2500 });
      await lock.query('ALTER TABLE user_profiles RENAME TO hall_put_outage_profiles');
      await lock.query('COMMIT');
      response = await pending;
    } finally {
      await lock.query('ROLLBACK');
      lock.release();
      await pending;
      if ((await db.query("SELECT to_regclass('hall_put_outage_profiles') AS renamed")).rows[0].renamed)
        await db.query('ALTER TABLE hall_put_outage_profiles RENAME TO user_profiles');
    }
  } else {
    await db.query('ALTER TABLE hall_preferences RENAME TO hall_put_outage_preferences');
    try {
      response = await put();
    } finally {
      await db.query('ALTER TABLE hall_put_outage_preferences RENAME TO hall_preferences');
    }
  }

  expect(response).toMatchObject({ status: 503, body: { code: 'HALL_UNAVAILABLE' } });
  const expectedRevision = before.revisions.preferences + 1;
  const [ownerSync, peerSync, otherSync] = await Promise.all([sync(first), sync(second), sync(stranger)]);
  const clear = { epoch: before.epoch, scope: 'preferences', revision: expectedRevision };
  expect(ownerEvents).toEqual([[clear], [clear]]);
  expect(ownerSync).toEqual({ epoch: before.epoch, revisions: { ...before.revisions, preferences: expectedRevision } });
  expect(peerSync).toEqual(ownerSync);
  expect(otherSync).toEqual(foreignBefore);
  expect(otherEvents).toEqual([]);
  const recovered = hallPreferencesSchema.parse((await api.get(path + 'preferences').set(owner.auth).expect(200)).body);
  expect(recovered.stamp).toMatchObject({ epoch: before.epoch, revision: expectedRevision });
  expect(recovered.visibility).toEqual(initial.visibility);
  expect(recovered.look).toEqual(initial.look);

  await api.put(path + field).set(owner.auth).send({ ...writes[field], expectedRevision: 99 }).expect(409);
  expect(await sync(first)).toEqual(ownerSync);
  expect(await sync(second)).toEqual(peerSync);
  expect(ownerEvents).toEqual([[clear], [clear]]);
});

test('a failed preference save rolls back without invalidating either account', async () => {
  const { owner, first, second, stranger, initial, before, foreignBefore, ownerEvents, otherEvents } = await fixture();
  await db.query(`CREATE FUNCTION refuse_090_put_save() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN RAISE EXCEPTION 'injected save failure'; END; $$;
    CREATE TRIGGER refuse_090_put_save BEFORE INSERT OR UPDATE ON hall_preferences
    FOR EACH ROW EXECUTE FUNCTION refuse_090_put_save()`);
  try {
    expect((await api.put(path + 'appearance').set(owner.auth).send(writes.appearance).expect(503)).body.code)
      .toBe('HALL_UNAVAILABLE');
  } finally {
    await db.query('DROP TRIGGER refuse_090_put_save ON hall_preferences; DROP FUNCTION refuse_090_put_save()');
  }
  expect(await Promise.all([sync(first), sync(second), sync(stranger)])).toEqual([before, before, foreignBefore]);
  expect(ownerEvents).toEqual([[], []]);
  expect(otherEvents).toEqual([]);
  const recovered = hallPreferencesSchema.parse((await api.get(path + 'preferences').set(owner.auth).expect(200)).body);
  expect(recovered.stamp.revision).toBe(initial.stamp.revision);
  expect(recovered.visibility).toEqual(initial.visibility);
  expect(recovered.look).toEqual(initial.look);
});
