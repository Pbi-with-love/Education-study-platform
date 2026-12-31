import { expect, test, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import { avatarAppearanceSchema, clientEventSchemas, hallPreferencesSchema, hallSyncResultSchema, type HallInvalidate,
  type HallPreferences, type HallScope } from '@nexus/contracts';
import { api, createRoom, db, register } from '../helpers/fixtures.ts';
import { client, connect, waitFor } from '../helpers/socket.ts';
import { restart } from '../helpers/boot.ts';

type Account = Awaited<ReturnType<typeof register>>;
const base = '/api/users/hall-';
const fallback = {
  skin: 1, face: 'A', hair: 'Tousled', top: 'Sweater', topColor: 'rust',
  bottom: 'Trousers', bottomColor: 'charcoal', acc: ['Headphones'],
};
const oldLook = { ...fallback, top: 'Vest' };
const newLook = { ...fallback, hair: 'Braids', acc: ['Backpack', 'Glasses'], set: 'Academy', cut: 1 };
const get = (me: Account) => api.get(base + 'preferences').set(me.auth);
const put = (me: Account, field: string, input: object) => api.put(base + field).set(me.auth).send(input);
const visible = (me: Account, expectedRevision: number, value = 'private') =>
  put(me, 'visibility', { value, expectedRevision });
const appearance = (me: Account, expectedRevision: number, look: object = newLook) =>
  put(me, 'appearance', { expectedRevision, catalogVersion: 1, appearance: look });
const ack = (tab: Socket, event: string, payload: object) => tab.timeout(2200).emitWithAck(event, payload);
async function sync(tab: Socket, scopes: HallScope[]) {
  const result = await ack(tab, 'hall:sync', { scopes });
  expect(result).toMatchObject({ ok: true });
  return hallSyncResultSchema.parse(result.data);
}
function changes(tab: Socket) {
  const events: HallInvalidate[] = [];
  tab.on('hall:invalidate', event => events.push(event));
  return events;
}
function confirmed(response: { body: unknown; headers: Record<string, unknown> }) {
  expect(response.headers['cache-control']).toBe('private, no-store');
  const data = hallPreferencesSchema.parse(response.body);
  expect(Date.parse(data.stamp.validUntil) - Date.parse(data.stamp.serverTime)).toBe(30_000);
  return data;
}
const fields = ({ visibility, look, stamp }: HallPreferences) => ({ visibility, look, revision: stamp.revision });

test('defaults, strict catalog and stale writes, canonical no-op, export and deletion', async () => {
  const me = await register(), other = await register();
  await api.get(base + 'preferences').expect(401);
  const initial = confirmed(await get(me).expect(200));
  expect(initial.visibility).toEqual({ value: null, revision: 0 });
  expect(initial.look).toEqual({ catalogVersion: 1, revision: 0, appearance: avatarAppearanceSchema.parse(fallback) });
  expect(initial.stamp.revision).toBe(0);
  const stored = async () => (await db.query('SELECT * FROM hall_preferences WHERE user_id=$1', [me.user.id])).rows;
  expect(await stored()).toEqual([]);
  const invalid = [
    { ...newLook, id: other.user.id }, { ...newLook, skin: 6 }, { ...newLook, set: 'Winter' },
    { ...newLook, acc: ['Glasses', 'Glasses'] }, { ...newLook, hairColor: 'red' },
  ];
  for (const draft of invalid)
    expect((await appearance(me, 0, draft).expect(400)).body.code).toBe('INVALID_INPUT');
  expect((await put(me, 'visibility', { value: 'public', expectedRevision: 0, userId: other.user.id }).expect(400)).body.code)
    .toBe('INVALID_INPUT');
  expect((await put(me, 'appearance', { catalogVersion: 2, expectedRevision: 0, appearance: newLook }).expect(409)).body.code)
    .toBe('INVALID_STATE');
  expect(await stored()).toEqual([]);
  const result = confirmed(await appearance(me, 0).expect(200));
  expect(result.look.appearance).toEqual(avatarAppearanceSchema.parse(newLook));
  expect(result.visibility).toEqual(initial.visibility);
  const again = confirmed(await appearance(me, 1, { ...newLook, acc: ['Glasses', 'Backpack'] }).expect(200));
  expect(fields(again)).toEqual(fields(result));
  expect((await appearance(me, 0).expect(409)).body.code).toBe('INVALID_STATE');
  const saved = confirmed(await visible(me, 0, 'public').expect(200));
  expect(fields(confirmed(await visible(me, 1, 'public').expect(200)))).toEqual(fields(saved));
  expect((await visible(me, 0, 'public').expect(409)).body.code).toBe('INVALID_STATE');
  expect((await stored()).length).toBe(1);
  expect(fields(confirmed(await get(other).expect(200)))).toEqual(fields(initial));
  const ownerExport = (await api.get('/api/users/me/export').set(me.auth).expect(200)).body;
  expect(ownerExport.identity.hallPreferences).toEqual({ visibility: saved.visibility, look: saved.look });
  const foreignExport = (await api.get('/api/users/me/export').set(other.auth).expect(200)).body;
  expect(foreignExport.identity.hallPreferences).toEqual({ visibility: initial.visibility, look: initial.look });
  await api.delete('/api/users/me').set(me.auth).send({ password: me.credentials.password }).expect(200);
  expect(await stored()).toEqual([]);
  await get(me).expect(401);
});

test.each(['visibility', 'appearance'] as const)('complete revisions 11 and 12 when %s commits first', async first => {
  const me = await register();
  for (let revision = 0; revision < 5; revision++) {
    await visible(me, revision, revision % 2 ? 'private' : 'public').expect(200);
    await appearance(me, revision, revision % 2 ? newLook : oldLook).expect(200);
  }
  const tab = await connect(me.token);
  const invalidated = changes(tab);
  const initial = confirmed(await get(me).expect(200));
  expect(initial.stamp.revision).toBe(10);
  expect((await sync(tab, ['preferences'])).revisions.preferences).toBe(10);
  const changeVisibility = () => visible(me, 5).expect(200);
  const changeLook = () => appearance(me, 5).expect(200);
  const firstSave = first === 'visibility' ? changeVisibility : changeLook;
  const secondSave = first === 'visibility' ? changeLook : changeVisibility;
  const [reply11, event11] = await Promise.all([firstSave(), waitFor<HallInvalidate>(tab, 'hall:invalidate')]);
  const [reply12] = await Promise.all([secondSave(), waitFor<HallInvalidate>(tab, 'hall:invalidate')]);
  const eleven = confirmed(reply11), twelve = confirmed(reply12);
  expect(eleven.stamp.revision).toBe(11);
  expect(eleven.visibility).toEqual(first === 'visibility' ? { value: 'private', revision: 6 } : initial.visibility);
  expect(eleven.look).toEqual(first === 'appearance'
    ? { catalogVersion: 1, revision: 6, appearance: avatarAppearanceSchema.parse(newLook) } : initial.look);
  expect(fields(twelve)).toEqual({
    revision: 12, visibility: { value: 'private', revision: 6 },
    look: { catalogVersion: 1, revision: 6, appearance: avatarAppearanceSchema.parse(newLook) },
  });
  const event12 = { epoch: initial.stamp.epoch, scope: 'preferences', revision: 12 };
  expect(invalidated).toEqual([{ ...event12, revision: 11 }, event12]);
  // Each receiver sees the actual server packets, with different delayed packets from revision 11.
  for (const delivery of [[twelve, event11, eleven], [event11, twelve, eleven]]) {
    let watermark = initial.stamp.revision;
    let rendered: HallPreferences | undefined = initial;
    for (const packet of delivery) {
      if ('stamp' in packet) {
        expect(packet.stamp.epoch).toBe(initial.stamp.epoch);
        if (packet.stamp.revision >= watermark) {
          watermark = packet.stamp.revision;
          rendered = packet;
        }
      } else if (packet.revision > watermark) {
        watermark = packet.revision;
        rendered = undefined;
        expect(packet.revision).toBe(11);
      }
    }
    expect(rendered).toBe(twelve);
  }
  expect(fields(confirmed(await get(me).expect(200)))).toEqual(fields(twelve));
});

test('same-field conflict waits on the account lock and only the winning value is committed', async () => {
  const me = await register(), tab = await connect(me.token);
  const events = changes(tab);
  await sync(tab, ['preferences']);
  const before = confirmed(await get(me).expect(200));
  const lock = await db.connect();
  let writes: Promise<Awaited<ReturnType<typeof get>>[]> | undefined;
  try {
    await lock.query('BEGIN');
    await lock.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [me.user.id]);
    writes = Promise.all([visible(me, 0), visible(me, 0, 'public')]);
    await vi.waitFor(async () => {
      const result = await db.query(`SELECT pid FROM pg_stat_activity WHERE datname=current_database()
        AND wait_event_type='Lock' AND query LIKE '%FOR UPDATE%' AND pid<>pg_backend_pid()`);
      expect(result.rowCount).toBe(2);
    });
    expect(events).toEqual([]);
  } finally {
    await lock.query('ROLLBACK');
    lock.release();
    await writes;
  }
  const replies = await writes!;
  expect(replies.map(response => response.status).sort()).toEqual([200, 409]);
  expect(replies.find(response => response.status === 409)?.body.code).toBe('INVALID_STATE');
  const winner = confirmed(replies.find(response => response.status === 200)!);
  expect(fields(confirmed(await get(me).expect(200)))).toEqual(fields(winner));
  expect(winner.visibility.revision).toBe(1);
  expect(winner.look).toEqual(before.look);
  expect((await sync(tab, ['preferences'])).revisions.preferences).toBe(1);
  expect(events).toEqual([{ epoch: before.stamp.epoch, scope: 'preferences', revision: 1 }]);
});

test('commit failure rolls back both state and notification', async () => {
  const me = await register(), tab = await connect(me.token);
  const before = confirmed(await appearance(me, 0).expect(200));
  const events = changes(tab);
  await sync(tab, ['preferences']);
  await db.query(`CREATE FUNCTION refuse_090_commit() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN RAISE EXCEPTION 'injected commit failure'; END; $$;
    CREATE CONSTRAINT TRIGGER refuse_090_commit AFTER UPDATE ON hall_preferences
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse_090_commit()`);
  try {
    await visible(me, 0, 'public').expect(503);
    expect(fields(confirmed(await get(me).expect(200)))).toEqual(fields(before));
    expect((await sync(tab, ['preferences'])).revisions.preferences).toBe(before.stamp.revision);
    expect(events).toEqual([]);
  } finally {
    await db.query('DROP TRIGGER refuse_090_commit ON hall_preferences; DROP FUNCTION refuse_090_commit()');
  }
  await visible(me, 0, 'public').expect(200);
});

test('an unrecognized persisted appearance falls back without changing its revision', async () => {
  const me = await register();
  await appearance(me, 0).expect(200);
  await db.query("UPDATE hall_preferences SET appearance='{}' WHERE user_id=$1", [me.user.id]);
  const data = confirmed(await get(me).expect(200));
  expect(data.look).toEqual({ catalogVersion: 1, revision: 1, appearance: avatarAppearanceSchema.parse(fallback) });
  expect((await db.query('SELECT appearance FROM hall_preferences WHERE user_id=$1', [me.user.id])).rows)
    .toEqual([{ appearance: {} }]);
  expect(confirmed(await appearance(me, 1).expect(200)).look.revision).toBe(2);
});

test('verification failure reports unavailable, clears preferences and permits a fresh sync', async () => {
  const me = await register(), tab = await connect(me.token);
  const state = await sync(tab, ['preferences']);
  const invalidation = waitFor<HallInvalidate>(tab, 'hall:invalidate');
  await db.query('ALTER TABLE hall_preferences RENAME TO hall_preferences_unavailable_090');
  try {
    expect((await get(me).expect(503)).body.code).toBe('HALL_UNAVAILABLE');
    expect(await invalidation).toEqual({ epoch: state.epoch, scope: 'preferences', revision: 1 });
    expect(await ack(tab, 'hall:sync', { scopes: ['preferences'] })).toMatchObject({ code: 'HALL_UNAVAILABLE' });
  } finally {
    await db.query('ALTER TABLE hall_preferences_unavailable_090 RENAME TO hall_preferences');
  }
  const recovered = await sync(tab, ['preferences']);
  expect(confirmed(await get(me).expect(200)).stamp.revision).toBe(recovered.revisions.preferences);
  expect(recovered.revisions.preferences).toBeGreaterThan(0);
});

test('subscription replacement, account isolation, disconnect and new process epoch', async () => {
  const me = await register(), other = await register();
  const tab = await connect(me.token), peer = await connect(me.token), stranger = await connect(other.token);
  const events = changes(tab), peerEvents = changes(peer), stray = changes(stranger);
  const initial = await sync(tab, ['tables', 'preferences']);
  await sync(peer, ['preferences']);
  await sync(stranger, ['preferences']);
  expect(initial.revisions).toEqual({ tables: 0, friends: 0, preferences: 0 });
  expect((await ack(tab, 'hall:sync', { scopes: ['preferences', 'preferences'] })).code).toBe('INVALID_INPUT');
  expect((await ack(tab, 'hall:sync', { scopes: [], roomId: crypto.randomUUID() })).code).toBe('INVALID_INPUT');
  await visible(me, 0, 'public').expect(200);
  expect((await sync(tab, ['friends'])).revisions).toEqual({ tables: 0, friends: 0, preferences: 1 });
  await appearance(me, 0).expect(200);
  await sync(peer, []);
  await visible(me, 1).expect(200);
  const snapshot = (revision: number) => ({ epoch: initial.epoch, scope: 'preferences', revision });
  expect(events).toEqual([snapshot(1)]);
  expect(peerEvents).toEqual([snapshot(1), snapshot(2)]);
  expect((await sync(stranger, ['preferences'])).revisions.preferences).toBe(0);
  expect(stray).toEqual([]);
  await sync(tab, ['preferences']);
  tab.disconnect();
  const replacement = await connect(me.token), replacementEvents = changes(replacement);
  await visible(me, 2, 'public').expect(200);
  expect((await sync(replacement, ['preferences'])).revisions.preferences).toBe(4);
  expect(replacementEvents).toEqual([]);
  await restart();
  const restarted = await sync(await connect(me.token), ['preferences']);
  expect(restarted.epoch).not.toBe(initial.epoch);
  const data = confirmed(await get(me).expect(200));
  expect(data.stamp).toMatchObject({ epoch: restarted.epoch, revision: restarted.revisions.preferences });
  expect(data.visibility).toEqual({ value: 'public', revision: 3 });
});

test('hall sync is authenticated, queued, rate limited and independent of room and Watch role gates', async () => {
  const anonymous = client();
  await waitFor(anonymous, 'connect_error');
  const me = await register(), host = await register(), watcher = await register();
  const room = await createRoom(host, undefined, { visibility: 'public', roomType: 'chill' });
  const roomId = room.id, sessionId = room.activeSessionId;
  const tab = await connect(me.token), watch = await connect(watcher.token);
  await sync(tab, ['preferences']);
  const requestId = crypto.randomUUID(), questionId = crypto.randomUUID(), messageId = crypto.randomUUID();
  const inputs = {
    'message:delete': { messageId }, 'question:delete': { questionId },
    'question:ask': { body: 'Help?', isAnonymous: false }, 'question:vote': { questionId, vote: true },
    'question:accept': { questionId, messageId }, 'goal:set': { goals: [{ text: 'Read' }] },
    'goal:toggle': { goalId: crypto.randomUUID(), done: true }, 'room:leave': { sessionId }, 'room:close': {},
    'room:preview:set': { requestId, enabled: true }, 'media:join': { requestId },
    'media:source': { requestId, grantId: requestId, mediaEpoch: 1, source: 'camera', enabled: true },
    'room:phase:set': { phase: 'SOLUTION' }, 'participant:status': { status: 'reading' },
    'chat:send': { sessionId, body: 'before' }, 'reaction:send': { messageId, reaction: '👍' },
    'reaction:remove': { messageId, reaction: '👍' }, 'pomodoro:start': {}, 'pomodoro:pause': {},
    'pomodoro:resume': {}, 'pomodoro:cancel': {},
  } satisfies Record<Exclude<keyof typeof clientEventSchemas, 'room:join' | 'media:leave'>, object>;
  for (const [event, input] of Object.entries(inputs))
    expect(await ack(tab, event, { roomId, ...input }), event).toMatchObject({ code: 'NOT_IN_ROOM' });
  const controlEvents = ['room:phase:set', 'pomodoro:start', 'pomodoro:pause', 'pomodoro:resume', 'pomodoro:cancel'];
  const memberEvents = ['message:delete', 'question:delete', 'question:ask', 'question:vote', 'question:accept',
    'goal:set', 'goal:toggle', 'participant:status', 'chat:send', 'reaction:send', 'reaction:remove'];
  expect(await ack(tab, 'room:join', { roomId })).toMatchObject({ code: 'NOT_A_MEMBER' });
  await api.post('/api/rooms/' + roomId + '/join').set(me.auth).expect(200);
  expect(await ack(tab, 'room:join', { roomId })).toMatchObject({ ok: true });
  await sync(tab, ['preferences']);
  expect(await ack(tab, 'room:close', { roomId })).toMatchObject({ code: 'NOT_HOST' });
  expect(await ack(tab, 'chat:send', { roomId: crypto.randomUUID(), sessionId, body: 'wrong' })).toMatchObject({ code: 'NOT_IN_ROOM' });
  expect(await ack(tab, 'chat:send', { roomId, sessionId, body: 'seated' })).toMatchObject({ ok: true });
  expect(await ack(watch, 'room:join', { roomId, lurk: true })).toMatchObject({ ok: true });
  await sync(watch, ['preferences']);
  for (const [event, input] of Object.entries(inputs)) {
    const code = memberEvents.includes(event) ? 'READ_ONLY' : controlEvents.includes(event) ? 'NOT_CONTROLLER'
      : event === 'room:close' || event === 'room:preview:set' ? 'NOT_HOST' : undefined;
    if (code) expect(await ack(watch, event, { roomId, ...input }), event).toMatchObject({ code });
  }
  const order: string[] = [];
  await Promise.all([
    ack(tab, 'hall:sync', { scopes: [] }).then(result => { expect(result.ok).toBe(true); order.push('hall'); }),
    ack(tab, 'chat:send', { roomId, sessionId, body: 'queued' }).then(result => { expect(result.ok).toBe(true); order.push('room'); }),
  ]);
  expect(order).toEqual(['hall', 'room']);
  const blocked = await register(), blockedTab = await connect(blocked.token);
  await db.query("UPDATE users SET status='suspended' WHERE id=$1", [blocked.user.id]);
  expect(await ack(blockedTab, 'hall:sync', { scopes: ['preferences'] })).toMatchObject({ code: 'SUSPENDED' });
  await get(blocked).expect(403);
  const burst = await Promise.all(Array.from({ length: 40 }, () => ack(watch, 'hall:sync', { scopes: [] })));
  expect(burst.some(reply => reply.code === 'RATE_LIMITED')).toBe(true);
});
