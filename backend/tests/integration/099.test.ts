import type { Socket } from 'socket.io-client';
import { expect, test } from 'vitest';
import { avatarAppearanceSchema, hallFriendsResponseSchema, hallSeatingResponseSchema, hallSyncResultSchema,
  type HallInvalidate, type HallScope } from '@nexus/contracts';
import '../helpers/boot.ts';
import { api, createRoom, db, register, vacate } from '../helpers/fixtures.ts';
import { createGroup, gurl } from '../helpers/groups.ts';
import { connect } from '../helpers/socket.ts';

type Account = Awaited<ReturnType<typeof register>>;
const fallback = avatarAppearanceSchema.parse({
  skin: 1, face: 'A', hair: 'Tousled', top: 'Sweater', topColor: 'rust',
  bottom: 'Trousers', bottomColor: 'charcoal', acc: ['Headphones'],
});
const chosen = avatarAppearanceSchema.parse({ ...fallback, hair: 'Braids', acc: ['Glasses'], set: 'Winter' });

async function named(displayName: string) {
  const who = await register();
  await api.put('/api/users/profile').set(who.auth).send({ displayName }).expect(200);
  return who;
}
const saveLook = (who: Account, expectedRevision: number, appearance: object = chosen) =>
  api.put('/api/users/hall-appearance').set(who.auth).send({ catalogVersion: 1, expectedRevision, appearance });
const join = (who: Account, roomId: string, body: object = {}) =>
  api.post(`/api/rooms/${roomId}/join`).set(who.auth).send(body).expect(200);
async function sit(who: Account, roomId: string, body: object = {}) {
  const tab = await connect(who.token);
  expect(await tab.timeout(5000).emitWithAck('room:join', { roomId, ...body })).toMatchObject({ ok: true });
  return tab;
}
const leave = (tab: Socket, roomId: string) => tab.timeout(5000).emitWithAck('room:leave', { roomId });
async function seating(viewer: Account, ...ids: string[]) {
  const res = await api.get('/api/rooms/hall-seating?' + ids.map(id => 'roomId=' + id).join('&'))
    .set(viewer.auth).expect(200);
  return hallSeatingResponseSchema.parse(res.body).tables;
}
async function tableOf(viewer: Account, friend: Account) {
  const res = await api.get('/api/social/friends').set(viewer.auth).expect(200);
  return hallFriendsResponseSchema.parse(res.body).friends.find(row => row.userId === friend.user.id)?.table;
}
async function follow(who: Account, whom: Account) {
  await api.put('/api/social/sharing').set(whom.auth).send({ sessions: true }).expect(200);
  await api.put('/api/social/following/' + whom.user.id).set(who.auth).expect(200);
}
async function befriend(a: Account, b: Account) {
  await follow(a, b);
  await follow(b, a);
}
const settle = () => new Promise(resolve => setTimeout(resolve, 400));
const suspend = (who: Account) => db.query("UPDATE users SET status='suspended' WHERE id=$1", [who.user.id]);

test('every ready seated person is named with their look, whatever was stored as visibility', async () => {
  const viewer = await register();
  const none = await named('No Row'), hidden = await named('Was Private');
  const broken = await named('Broken'), gone = await named('Gone');
  await saveLook(hidden, 0).expect(200);
  await db.query("UPDATE hall_preferences SET visibility='private',visibility_revision=1 WHERE user_id=$1",
    [hidden.user.id]);
  await saveLook(broken, 0).expect(200);
  await db.query("UPDATE hall_preferences SET appearance='{}' WHERE user_id=$1", [broken.user.id]);
  const room = await createRoom(await register());
  for (const who of [none, hidden, broken, gone]) {
    await befriend(viewer, who);
    await join(who, room.id);
    await sit(who, room.id);
  }
  await suspend(gone);
  const look = (appearance: object, revision: number) => ({ catalogVersion: 1, revision, appearance });
  expect((await seating(viewer, room.id))[0].seats).toEqual([
    { seatId: 's02', displayName: 'No Row', look: look(fallback, 0) },
    { seatId: 's03', displayName: 'Was Private', look: look(chosen, 1) },
    { seatId: 's04', displayName: 'Broken', look: look(fallback, 1) },
    { seatId: 's05', displayName: null, look: null },
  ]);
  for (const who of [none, hidden, broken])
    expect(await tableOf(viewer, who)).toEqual({ roomId: room.id, title: room.title });
});

test('the seat schema refuses a name without a look and a look without a name', () => {
  const look = { catalogVersion: 1, revision: 0, appearance: fallback };
  const parse = (seat: object) => hallSeatingResponseSchema.safeParse({
    ok: true, mapVersion: 2,
    stamp: { epoch: 'e', revision: 0, serverTime: '2027-01-01T00:00:00.000Z', validUntil: '2027-01-01T00:00:30.000Z' },
    tables: [{ roomId: crypto.randomUUID(), anchorId: null, seats: [{ seatId: 's01', ...seat }] }],
  }).success;
  expect(parse({ displayName: 'Mira', look })).toBe(true);
  expect(parse({ displayName: null, look: null })).toBe(true);
  expect(parse({ displayName: 'Mira', look: null })).toBe(false);
  expect(parse({ displayName: null, look })).toBe(false);
  expect(parse({ displayName: null })).toBe(false);
});

test('private, group, watched, pending, dropped, locked, banned and one-way seats stay hidden', async () => {
  const viewer = await register(), friend = await named('Fay'), host = await register();
  await befriend(viewer, friend);
  const nothing = async (roomId: string, shown: 'omitted' | 'empty') => {
    expect((await seating(viewer, roomId)).map(table => table.seats)).toEqual(shown === 'omitted' ? [] : [[]]);
    expect(await tableOf(viewer, friend)).toBeNull();
  };

  const secret = await createRoom(host, undefined, { visibility: 'private' });
  await vacate(host);
  const invite = (await api.post(`/api/rooms/${secret.id}/invites`).set(host.auth).send({}).expect(201)).body.invite;
  await join(friend, secret.id, { inviteCode: invite.code });
  const inSecret = await sit(friend, secret.id);
  await nothing(secret.id, 'omitted');
  await leave(inSecret, secret.id);

  const owner = await register();
  const group = await createGroup(owner);
  await db.query('INSERT INTO group_members (group_id,user_id) VALUES ($1,$2)', [group.id, friend.user.id]);
  const groupRoom = (await api.post(gurl(group.id, '/room')).set(owner.auth).expect(201)).body.room;
  await join(friend, groupRoom.id);
  const inGroup = await sit(friend, groupRoom.id);
  await nothing(groupRoom.id, 'omitted');
  await leave(inGroup, groupRoom.id);

  const room = await createRoom(host);
  await vacate(host);
  const watching = await sit(friend, room.id, { lurk: true });
  await nothing(room.id, 'empty');
  await leave(watching, room.id);

  await join(friend, room.id);
  await nothing(room.id, 'empty'); // pending
  const tab = await sit(friend, room.id);
  expect((await seating(viewer, room.id))[0].seats.map(seat => seat.displayName)).toEqual(['Fay']);

  const followed = await named('Followed'), follower = await named('Follower');
  await follow(viewer, followed);
  await follow(follower, viewer);
  for (const who of [followed, follower]) {
    await join(who, room.id);
    await sit(who, room.id);
    expect(await tableOf(viewer, who)).toBeUndefined();
  }

  await db.query('UPDATE study_rooms SET preview_enabled=false WHERE id=$1', [room.id]);
  await nothing(room.id, 'empty');
  await db.query('UPDATE study_rooms SET preview_enabled=true WHERE id=$1', [room.id]);
  tab.disconnect();
  await settle();
  expect((await seating(viewer, room.id))[0].seats.map(seat => seat.displayName)).toEqual(['Followed', 'Follower']);
  expect(await tableOf(viewer, friend)).toBeNull();

  await sit(friend, room.id);
  await db.query("INSERT INTO room_members (room_id,user_id,role,member_status) VALUES ($1,$2,'member','banned')",
    [room.id, viewer.user.id]);
  await nothing(room.id, 'omitted');
});

test('the personal visibility choice is gone from the API and the export', async () => {
  const me = await register();
  await api.put('/api/users/hall-visibility').set(me.auth).send({ value: 'public', expectedRevision: 0 }).expect(404);
  const read = (await api.get('/api/users/hall-preferences').set(me.auth).expect(200)).body;
  expect(Object.keys(read).sort()).toEqual(['look', 'ok', 'stamp']);
  const saved = (await saveLook(me, 0).expect(200)).body;
  expect(Object.keys(saved).sort()).toEqual(['look', 'ok', 'stamp']);
  expect(saved.stamp.revision).toBe(1);
  const exported = (await api.get('/api/users/me/export').set(me.auth).expect(200)).body;
  expect(exported.identity.hallPreferences).toEqual({ look: saved.look });
});

async function watch(who: Account) {
  const tab = await connect(who.token);
  const events: HallInvalidate[] = [];
  tab.on('hall:invalidate', event => events.push(event));
  const scopes: HallScope[] = ['tables', 'friends', 'preferences'];
  hallSyncResultSchema.parse((await tab.timeout(3000).emitWithAck('hall:sync', { scopes })).data);
  const take = () => events.splice(0).map(event => event.scope).sort();
  return { tab, take };
}

test('a changed look signals tables only while its owner is named in the hall', async () => {
  const viewer = await register(), who = await named('Cas'), host = await register();
  await befriend(viewer, who);
  const room = await createRoom(host);
  await join(who, room.id);
  const tab = await sit(who, room.id);
  const seats: unknown[] = [];
  tab.on('room:seating', event => seats.push(event));
  await settle();
  const friend = await watch(viewer), stranger = await watch(await register()), owner = await watch(who);
  async function save(revision: number, appearance: object, tables: string[], status = 200) {
    await saveLook(who, revision, appearance).expect(status);
    await settle();
    expect(friend.take()).toEqual(tables);
    expect(stranger.take()).toEqual(tables);
    return owner.take();
  }

  expect(await save(0, chosen, ['tables'])).toEqual(['preferences', 'tables']);
  expect(seats.length).toBeGreaterThan(0);
  expect(await save(1, chosen, [])).toEqual([]);

  await db.query(`CREATE FUNCTION refuse_099() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN RAISE EXCEPTION 'injected commit failure'; END; $$;
    CREATE CONSTRAINT TRIGGER refuse_099 AFTER UPDATE ON hall_preferences
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse_099()`);
  try {
    expect(await save(1, fallback, [], 503)).toEqual([]);
  } finally {
    await db.query('DROP TRIGGER refuse_099 ON hall_preferences; DROP FUNCTION refuse_099()');
  }

  const lock = (enabled: boolean) =>
    db.query('UPDATE study_rooms SET preview_enabled=$2 WHERE id=$1', [room.id, enabled]);
  await lock(false);
  expect(await save(1, fallback, [])).toEqual(['preferences']);
  await lock(true);

  await suspend(who);
  expect(await save(2, chosen, [], 403)).toEqual([]);
  await db.query("UPDATE users SET status='active' WHERE id=$1", [who.user.id]);
});

test('no look signal from a private room, a group room or a watcher', async () => {
  const viewer = await register(), stranger = await watch(viewer);
  async function quiet(who: Account) {
    await settle();
    stranger.take();
    await saveLook(who, 0).expect(200);
    await settle();
    expect(stranger.take()).toEqual([]);
  }
  const secretive = await register();
  const secret = await createRoom(secretive, undefined, { visibility: 'private' });
  await sit(secretive, secret.id);
  await quiet(secretive);

  const grouped = await register();
  const group = await createGroup(grouped);
  const groupRoom = (await api.post(gurl(group.id, '/room')).set(grouped.auth).expect(201)).body.room;
  await join(grouped, groupRoom.id);
  await sit(grouped, groupRoom.id);
  await quiet(grouped);

  const watcher = await register(), host = await register();
  const room = await createRoom(host);
  await sit(watcher, room.id, { lurk: true });
  await quiet(watcher);
});
