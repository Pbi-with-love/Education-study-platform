import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import type { Socket } from 'socket.io-client';
import { expect, test, vi } from 'vitest';
import { anchorIdSchema, hallFriendsResponseSchema, hallSeatingResponseSchema, hallSyncResultSchema,
  type HallInvalidate, type HallScope } from '@nexus/contracts';
import { restart, runJob } from '../helpers/boot.ts';
import { api, createAndVacate, createRoom, db, register, vacate } from '../helpers/fixtures.ts';
import { createGroup, gurl } from '../helpers/groups.ts';
import { connect } from '../helpers/socket.ts';

type Account = Awaited<ReturnType<typeof register>>;
const rename = (who: Account, displayName: string) =>
  api.put('/api/users/profile').set(who.auth).send({ displayName }).expect(200);
async function named(displayName: string) {
  const who = await register();
  await rename(who, displayName);
  return who;
}
async function consent(who: Account, value: 'public' | 'private', revision = 0) {
  await api.put('/api/users/hall-visibility').set(who.auth).send({ value, expectedRevision: revision }).expect(200);
}
const join = (who: Account, roomId: string, body: object = {}) =>
  api.post(`/api/rooms/${roomId}/join`).set(who.auth).send(body).expect(200);
async function sit(who: Account, roomId: string, body: object = {}) {
  const tab = await connect(who.token);
  expect(await tab.timeout(5000).emitWithAck('room:join', { roomId, ...body })).toMatchObject({ ok: true });
  return tab;
}
const leave = (tab: Socket, roomId: string) => tab.timeout(5000).emitWithAck('room:leave', { roomId });
const seatingUrl = (ids: string[]) => '/api/rooms/hall-seating?' + ids.map(id => 'roomId=' + id).join('&');
async function hallSeating(viewer: Account, ids: string[]) {
  const res = await api.get(seatingUrl(ids)).set(viewer.auth).expect(200).expect('Cache-Control', 'private, no-store');
  return hallSeatingResponseSchema.parse(res.body);
}
async function friendsOf(viewer: Account) {
  const res = await api.get('/api/social/friends').set(viewer.auth).expect(200)
    .expect('Cache-Control', 'private, no-store');
  return hallFriendsResponseSchema.parse(res.body);
}
const tables = async (viewer: Account, ...friends: Account[]) => {
  const list = (await friendsOf(viewer)).friends;
  return friends.map(who => list.find(row => row.userId === who.user.id)?.table);
};
const share = (who: Account, sessions: boolean) =>
  api.put('/api/social/sharing').set(who.auth).send({ sessions }).expect(200);
/** Following somebody needs them to share something; being friends afterwards does not. */
async function follow(who: Account, whom: Account) {
  await share(whom, true);
  await api.put('/api/social/following/' + whom.user.id).set(who.auth).expect(200);
}
async function befriend(a: Account, b: Account) {
  await follow(a, b);
  await follow(b, a);
}
async function hallRooms(viewer: Account) {
  const res = await api.get('/api/rooms/hall-rooms').set(viewer.auth).expect(200)
    .expect('Cache-Control', 'private, no-store');
  expect(res.body.ok).toBe(true);
  return res.body.rooms as { id: string }[];
}
const placements = async () => (await db.query<{ room_id: string; hall: string; anchor: string }>(
  'SELECT room_id,hall,anchor FROM hall_table_placements ORDER BY substr(anchor,2)::int')).rows;
const anchorOf = async (roomId: string) => (await placements()).find(row => row.room_id === roomId)?.anchor ?? null;
/** Rooms of earlier tests share the database. */
async function emptyHall() {
  await db.query("UPDATE study_rooms SET status='archived'");
  await runJob('attendance');
  expect(await placements()).toEqual([]);
}
const age = (roomId: string, days: number) =>
  db.query("UPDATE study_rooms SET created_at=now()-make_interval(days=>$2) WHERE id=$1", [roomId, days]);
/** A confirmed stay that ended this many days ago. */
const studied = (who: Account, roomId: string, days: number) => db.query(`INSERT INTO session_participants
  (session_id,user_id,joined_at,last_seen_at,left_at)
  SELECT id,$2,now()-make_interval(days=>$3,mins=>30),now()-make_interval(days=>$3),now()-make_interval(days=>$3)
  FROM room_sessions WHERE room_id=$1 LIMIT 1`, [roomId, who.user.id, days]);
async function newRoom(extra: object = {}) {
  return createAndVacate(await register(), undefined, extra);
}
/** Ten tables taken by rooms made 30+n days ago, the first one longest idle. */
async function fullIdleHall() {
  await emptyHall();
  const rooms = [];
  for (let i = 0; i < 10; i++) rooms.push(await newRoom());
  for (const [i, room] of rooms.entries()) await age(room.id, 40 - i);
  expect((await placements()).map(row => row.anchor)).toEqual(anchorIdSchema.options);
  return rooms;
}

async function sync(tab: Socket, scopes: HallScope[] = ['tables', 'friends']) {
  const result = await tab.timeout(3000).emitWithAck('hall:sync', { scopes });
  expect(result).toMatchObject({ ok: true });
  return hallSyncResultSchema.parse(result.data);
}
async function watch(who: Account, scopes?: HallScope[]) {
  const tab = await connect(who.token);
  const events: HallInvalidate[] = [];
  tab.on('hall:invalidate', event => events.push(event));
  await sync(tab, scopes);
  const count = (scope: HallScope) => events.filter(event => event.scope === scope).length;
  return { tab, events, count };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 250));
async function grew(seen: () => number, from: number) {
  await vi.waitFor(() => expect(seen()).toBeGreaterThan(from), { timeout: 3000 });
  await settle();
}
/** Holds the first query that matches until released. */
function hold(match: (sql: string) => boolean, when: 'before' | 'after') {
  const held = Promise.withResolvers<void>(), proceed = Promise.withResolvers<void>();
  const original = pg.Client.prototype.query as (...args: unknown[]) => Promise<unknown>;
  let taken = false;
  const spy = vi.spyOn(pg.Client.prototype, 'query').mockImplementation(function (this: pg.Client, ...args: unknown[]) {
    if (taken || !match(String(args[0]))) return original.apply(this, args) as never;
    taken = true;
    if (when === 'before') {
      held.resolve();
      return proceed.promise.then(() => original.apply(this, args)) as never;
    }
    return original.apply(this, args).then(async result => {
      held.resolve();
      await proceed.promise;
      return result;
    }) as never;
  });
  return { held: held.promise, release: () => proceed.resolve(), restore: () => { proceed.resolve(); spy.mockRestore(); } };
}

test('a name is shown only with saved public consent, and a private switch clears it', async () => {
  await emptyHall();
  const viewer = await named('Viewer');
  const open = await named('Open Olu'), shy = await named('Shy Sam'), unset = await named('Unset Una');
  await consent(open, 'public');
  await consent(shy, 'private');
  const room = await createRoom(await register());
  for (const who of [open, shy, unset]) {
    await befriend(viewer, who);
    await join(who, room.id);
  }
  await sit(open, room.id);
  await sit(shy, room.id);
  await sit(unset, room.id);
  const body = await hallSeating(viewer, [room.id]);
  expect(Object.keys(body).sort()).toEqual(['mapVersion', 'ok', 'stamp', 'tables']);
  expect(Object.keys(body.tables[0]).sort()).toEqual(['anchorId', 'roomId', 'seats']);
  expect(body.tables[0].anchorId).toBe(await anchorOf(room.id));
  // The host's seat is still pending.
  expect(body.tables[0].seats).toEqual([
    { seatId: 's02', displayName: 'Open Olu' },
    { seatId: 's03', displayName: null },
    { seatId: 's04', displayName: null },
  ]);
  const list = await friendsOf(viewer);
  expect(list.friends).toEqual([
    { userId: open.user.id, displayName: 'Open Olu', table: { roomId: room.id, title: 'Graphs' } },
    { userId: shy.user.id, displayName: 'Shy Sam', table: null },
    { userId: unset.user.id, displayName: 'Unset Una', table: null },
  ]);
  await consent(open, 'private', 1);
  expect((await hallSeating(viewer, [room.id])).tables[0].seats.map(seat => seat.displayName)).toEqual([null, null, null]);
  expect(await tables(viewer, open)).toEqual([null]);
});

test('private, group, watched, pending, dropped, locked and banned seats show nothing', async () => {
  await emptyHall();
  const viewer = await register(), friend = await named('Fay'), host = await register();
  await consent(friend, 'public');
  await befriend(viewer, friend);
  const nothing = async (roomId: string, shown: 'omitted' | 'empty') => {
    const body = await hallSeating(viewer, [roomId, crypto.randomUUID()]);
    expect(body.tables.map(row => ({ roomId: row.roomId, seats: row.seats })))
      .toEqual(shown === 'omitted' ? [] : [{ roomId, seats: [] }]);
    expect(await tables(viewer, friend)).toEqual([null]);
  };

  const hidden = await createRoom(host, undefined, { visibility: 'private' });
  await vacate(host);
  const invite = (await api.post(`/api/rooms/${hidden.id}/invites`).set(host.auth).send({}).expect(201)).body.invite;
  await join(friend, hidden.id, { inviteCode: invite.code });
  const inHidden = await sit(friend, hidden.id);
  await nothing(hidden.id, 'omitted');
  await leave(inHidden, hidden.id);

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
  expect(await tables(viewer, friend)).toEqual([{ roomId: room.id, title: 'Graphs' }]);
  tab.disconnect();
  await settle();
  await nothing(room.id, 'empty'); // the hold is still in grace

  await sit(friend, room.id);
  await sit(host, room.id);
  await db.query('UPDATE study_rooms SET preview_enabled=false WHERE id=$1', [room.id]);
  await nothing(room.id, 'empty');
  await db.query('UPDATE study_rooms SET preview_enabled=true WHERE id=$1', [room.id]);
  expect((await hallSeating(viewer, [room.id])).tables[0].seats).toHaveLength(2);
  expect((await hallRooms(viewer)).map(row => row.id)).toContain(room.id);

  await api.patch(`/api/rooms/${room.id}/members/${viewer.user.id}`).set(host.auth).send({ action: 'ban' }).expect(404);
  await db.query("INSERT INTO room_members (room_id,user_id,role,member_status) VALUES ($1,$2,'member','banned')",
    [room.id, viewer.user.id]);
  await nothing(room.id, 'omitted');
  expect((await hallRooms(viewer)).map(row => row.id)).not.toContain(room.id);
});

test('friends are mutual follows only, without suspended accounts and without any ranking', async () => {
  const me = await register();
  const [zed, amy, oneWay, removed, suspended] = [
    await named('Zed'), await named('Amy'), await named('One'), await named('Rem'), await named('Sus'),
  ];
  await follow(me, oneWay);
  for (const who of [zed, amy, removed, suspended]) await befriend(me, who);
  await api.delete('/api/social/followers/' + removed.user.id).set(me.auth).expect(200);
  await db.query("UPDATE users SET status='suspended' WHERE id=$1", [suspended.user.id]);
  for (const who of [me, zed, amy]) await share(who, false);
  const { friends } = await friendsOf(me);
  expect(friends).toEqual([
    { userId: amy.user.id, displayName: 'Amy', table: null },
    { userId: zed.user.id, displayName: 'Zed', table: null },
  ]);
  expect((await api.get('/api/social/friends').set(suspended.auth).expect(403)).body.code).toBe('SUSPENDED');
  await api.get('/api/social/friends').expect(401);
});

test('two rooms get different tables, an eleventh waits, a closed table is passed on, a restart moves nobody', async () => {
  await emptyHall();
  const viewer = await register();
  const pair = await Promise.all([newRoom(), newRoom()]);
  expect((await placements()).map(row => row.anchor)).toEqual(['L1', 'L2']);
  const host = await register();
  const first = await createAndVacate(host);
  for (let i = 0; i < 7; i++) await newRoom();
  expect((await placements()).map(row => row.anchor)).toEqual(anchorIdSchema.options);
  expect((await placements()).every(row => row.hall === 'library')).toBe(true);
  const eleventh = await newRoom();
  expect(await anchorOf(eleventh.id)).toBeNull();
  expect((await hallSeating(viewer, [eleventh.id])).tables).toEqual([{ roomId: eleventh.id, anchorId: null, seats: [] }]);
  const freed = await anchorOf(first.id);
  await api.post(`/api/rooms/${first.id}/close`).set(host.auth).send({}).expect(200);
  // Nothing of a closed room shows before the next run.
  expect((await hallSeating(viewer, [first.id])).tables).toEqual([]);
  expect((await hallRooms(viewer)).map(row => row.id)).not.toContain(first.id);
  await runJob('attendance');
  expect(await anchorOf(eleventh.id)).toBe(freed);
  const before = await placements();
  await restart();
  await runJob('attendance');
  expect(await placements()).toEqual(before);
  expect(before.map(row => row.room_id)).toEqual(expect.arrayContaining(pair.map(room => room.id)));
});

test('an idle room yields only to an active one and gets no table back ahead of others', async () => {
  const rooms = await fullIdleHall();
  const idle = await newRoom();
  // A new room is active: it takes the longest idle table as it is made.
  expect(await anchorOf(idle.id)).toBe('L1');
  expect(await anchorOf(rooms[0].id)).toBeNull();
  await age(idle.id, 20);
  await runJob('attendance');
  // Only idle rooms wait now.
  expect(await anchorOf(rooms[0].id)).toBeNull();
  expect(await anchorOf(idle.id)).toBe('L1');
  const members = await register();
  for (const room of [...rooms.slice(1), idle]) await studied(members, room.id, 1);
  await studied(members, rooms[0].id, 2);
  await runJob('attendance');
  expect(await anchorOf(rooms[0].id)).toBeNull();
  expect(await placements()).toHaveLength(10);
});

test('a room someone sits down in while tables are reassigned keeps its table', async () => {
  const rooms = await fullIdleHall();
  const who = await register();
  // Active rooms first, so the new one has to wait.
  for (const room of rooms) await studied(who, room.id, 1);
  const waiting = await newRoom();
  expect(await anchorOf(waiting.id)).toBeNull();
  await db.query("UPDATE session_participants SET last_seen_at=joined_at WHERE user_id=$1", [who.user.id]);
  const gate = hold(sql => sql.includes('study_rooms WHERE id=ANY($1)') && sql.includes('FOR NO KEY UPDATE'), 'before');
  try {
    const run = runJob('attendance');
    await gate.held;
    await join(await register(), rooms[0].id);
    gate.release();
    await run;
  } finally { gate.restore(); }
  expect(await anchorOf(rooms[0].id)).toBe('L1');
  expect(await anchorOf(waiting.id)).toBeNull();
  await runJob('attendance');
  expect(await anchorOf(rooms[0].id)).toBe('L1');
  expect(await anchorOf(rooms[1].id)).toBeNull();
  expect(await anchorOf(waiting.id)).toBe('L2');
});

test('hall-rooms reaches past the first page, keeps the Room shape and a fixed number of queries', async () => {
  await emptyHall();
  const viewer = await register();
  const quiet = await newRoom();
  const counted = async () => {
    await settle();
    const spy = vi.spyOn(pg.Client.prototype, 'query');
    try {
      const rooms = await hallRooms(viewer);
      return { rooms, queries: spy.mock.calls.length };
    } finally { spy.mockRestore(); }
  };
  const one = await counted();
  for (let i = 0; i < 9; i++) await newRoom();
  for (let i = 0; i < 6; i++) {
    const host = await register();
    await createRoom(host);
    await sit(host, (await db.query('SELECT id FROM study_rooms WHERE host_user_id=$1', [host.user.id])).rows[0].id);
  }
  const lobby = (await api.get('/api/rooms').set(viewer.auth).expect(200)).body;
  expect(lobby.publicRooms.map((row: { id: string }) => row.id)).not.toContain(quiet.id);
  const ten = await counted();
  expect(ten.rooms).toHaveLength(10);
  expect(ten.rooms[0].id).toBe(quiet.id);
  expect(ten.rooms.map(row => row.id)).toEqual((await placements()).map(row => row.room_id));
  expect(ten.queries).toBe(one.queries);
  expect(Object.keys(ten.rooms[0]).sort()).toEqual(Object.keys(lobby.publicRooms[0]).sort());
});

test('hall seating and friends use a fixed number of queries', async () => {
  await emptyHall();
  const viewer = await register();
  const seated = async () => {
    const who = await named('Q');
    await consent(who, 'public');
    await befriend(viewer, who);
    const room = await createRoom(who);
    await sit(who, room.id);
    return room.id as string;
  };
  const ids = [await seated()];
  const counted = async (work: () => Promise<unknown>) => {
    await settle();
    const spy = vi.spyOn(pg.Client.prototype, 'query');
    try {
      await work();
      return spy.mock.calls.length;
    } finally { spy.mockRestore(); }
  };
  const seating = await counted(() => hallSeating(viewer, ids));
  const friends = await counted(() => friendsOf(viewer));
  ids.push(await seated(), await seated());
  expect(await counted(() => hallSeating(viewer, ids))).toBe(seating);
  expect(await counted(() => friendsOf(viewer))).toBe(friends);
});

test('a read held across a switch to private keeps the older revision', async () => {
  await emptyHall();
  const viewer = await register(), who = await named('Held Hal');
  await consent(who, 'public');
  await befriend(viewer, who);
  const room = await createRoom(who);
  await sit(who, room.id);
  const observer = await watch(viewer);
  let revision = 1;
  for (const read of [
    () => hallSeating(viewer, [room.id]),
    () => friendsOf(viewer),
  ] as const) {
    const before = await read();
    const gate = hold(sql => sql.includes('hall_preferences') && sql.includes('display_name'), 'after');
    try {
      const pending = read();
      await gate.held;
      const seen = observer.events.length;
      await consent(who, 'private', revision++);
      await grew(() => observer.events.length, seen);
      gate.release();
      const stale = await pending;
      expect(stale.stamp.revision).toBe(before.stamp.revision);
      expect((await read()).stamp.revision).toBeGreaterThan(stale.stamp.revision);
    } finally { gate.restore(); }
    const seen = observer.events.length;
    await consent(who, 'public', revision++);
    await grew(() => observer.events.length, seen);
  }
});

test('invalidations reach every subscribed tab, stop on unsubscribe, and late subscribers see the raised revision', async () => {
  await emptyHall();
  const viewer = await register(), other = await register(), late = await register();
  const who = await named('Ivy');
  await consent(who, 'public');
  await befriend(viewer, who);
  const hostAccount = await register();
  const room = await createRoom(hostAccount);
  await vacate(hostAccount);
  const a = await watch(viewer), b = await watch(viewer), c = await watch(other);
  const all = () => [a, b, c].map(tab => [tab.count('tables'), tab.count('friends')]);
  const start = (await sync(a.tab)).revisions;

  // A pending hold says nothing.
  await join(who, room.id);
  await settle();
  expect(all()).toEqual([[0, 0], [0, 0], [0, 0]]);

  const tab = await sit(who, room.id);
  await grew(() => a.count('friends'), 0);
  expect(all()).toEqual([[1, 1], [1, 1], [1, 0]]);
  const now = (await sync(a.tab)).revisions;
  expect(now.tables).toBe(start.tables + 1);
  expect(now.friends).toBe(start.friends + 1);
  expect((await sync((await watch(late)).tab)).revisions.tables).toBe(now.tables);

  // A second tab and a saved look say nothing.
  const second = await sit(who, room.id);
  await api.put('/api/users/hall-appearance').set(who.auth).send({ catalogVersion: 1, expectedRevision: 0, appearance: {
    skin: 2, face: 'A', hair: 'Braids', top: 'Hoodie', topColor: 'sage', bottom: 'Wide', bottomColor: 'charcoal', acc: [],
  } }).expect(200);
  second.disconnect();
  await settle();
  expect(all()).toEqual([[1, 1], [1, 1], [1, 0]]);

  await sync(b.tab, []);
  await leave(tab, room.id);
  await grew(() => a.count('friends'), 1);
  expect(all()).toEqual([[2, 2], [1, 1], [2, 0]]);
});

test('a seat tells friends only when it can change what they see', async () => {
  await emptyHall();
  const viewer = await register();
  const anonymous = await named('Anon'), open = await named('Open');
  await consent(anonymous, 'private');
  await consent(open, 'public');
  await befriend(viewer, anonymous);
  await befriend(viewer, open);
  const [first, second, locked] = [await newRoom(), await newRoom(), await newRoom()];
  await db.query('UPDATE study_rooms SET preview_enabled=false WHERE id=$1', [locked.id]);
  const mine = await watch(viewer), again = await watch(viewer);
  async function visit(who: Account, roomId: string, friends: number) {
    const before = [mine.count('friends'), again.count('friends')];
    const seats = mine.count('tables');
    await join(who, roomId);
    const tab = await sit(who, roomId);
    await grew(() => mine.count('tables'), seats);
    expect([mine.count('friends'), again.count('friends')]).toEqual(before.map(n => n + friends));
    const seated = mine.count('tables');
    await leave(tab, roomId);
    await grew(() => mine.count('tables'), seated);
    expect([mine.count('friends'), again.count('friends')]).toEqual(before.map(n => n + 2 * friends));
  }
  await visit(anonymous, first.id, 0);
  await visit(anonymous, second.id, 0);
  await visit(open, first.id, 1);
  await visit(open, locked.id, 0);
  const before = mine.count('friends');
  await consent(open, 'private', 1);
  await grew(() => mine.count('friends'), before);
  expect(mine.count('friends')).toBe(before + 1);
});

test('every listed change invalidates exactly the accounts whose view it touches', async () => {
  await emptyHall();
  const viewer = await register(), stranger = await register();
  const who = await named('Cas');
  await consent(who, 'public');
  const host = await register();
  const room = await createRoom(host);
  await vacate(host);
  const mine = await watch(viewer), theirs = await watch(stranger);
  async function change(work: () => Promise<unknown>, expected: { tables: boolean; friends: boolean }, other = expected.tables) {
    const before = [mine.count('tables'), mine.count('friends'), theirs.count('tables'), theirs.count('friends')];
    await work();
    await settle();
    await settle();
    const after = [mine.count('tables'), mine.count('friends'), theirs.count('tables'), theirs.count('friends')];
    expect(after.map((value, i) => value > before[i])).toEqual([expected.tables, expected.friends, other, false]);
  }
  const both = { tables: true, friends: true }, friendsOnly = { tables: false, friends: true };
  const tablesOnly = { tables: true, friends: false }, none = { tables: false, friends: false };

  await change(() => follow(viewer, who), friendsOnly);
  await change(() => follow(who, viewer), friendsOnly);
  await join(who, room.id);
  let tab!: Socket;
  await change(async () => { tab = await sit(who, room.id); }, both);
  await change(() => rename(who, 'Casey'), both);
  await change(() => rename(who, 'Casey'), none);
  await change(() => consent(who, 'private', 1), both);
  await change(() => consent(who, 'public', 2), both);
  const command = async (value: boolean) => {
    const hostTab = await sit(host, room.id);
    await settle();
    return () => hostTab.timeout(3000).emitWithAck('room:preview:set',
      { roomId: room.id, requestId: crypto.randomUUID(), enabled: value });
  };
  const lock = await command(false);
  await change(lock, both);
  const unlock = await command(true);
  await change(unlock, both);
  await change(() => api.patch(`/api/rooms/${room.id}/members/${viewer.user.id}`).set(host.auth)
    .send({ action: 'ban' }).expect(404), none);
  await join(viewer, room.id);
  await vacate(viewer);
  await change(() => api.patch(`/api/rooms/${room.id}/members/${viewer.user.id}`).set(host.auth)
    .send({ action: 'ban' }).expect(200), both, false);
  await change(() => api.patch(`/api/rooms/${room.id}/members/${viewer.user.id}`).set(host.auth)
    .send({ action: 'unban' }).expect(200), both, false);
  await change(() => api.patch(`/api/rooms/${room.id}/members/${who.user.id}`).set(host.auth)
    .send({ action: 'kick' }).expect(200), both);
  expect(tab.connected).toBe(true);
  await change(() => api.delete('/api/social/following/' + who.user.id).set(viewer.auth).expect(200), friendsOnly);
  await change(() => follow(viewer, who), friendsOnly);

  // A private room says nothing to anybody else.
  await change(async () => {
    const secret = await createRoom(who, undefined, { visibility: 'private' });
    await sit(who, secret.id);
  }, none);
  await vacate(who);

  const admin = await register();
  await db.query("UPDATE users SET role='admin' WHERE id=$1", [admin.user.id]);
  await change(() => api.put(`/api/admin/users/${who.user.id}/suspension`).set(admin.auth)
    .send({ until: null, reason: 'test' }).expect(200), friendsOnly);
  await change(() => api.delete(`/api/admin/users/${who.user.id}/suspension`).set(admin.auth)
    .send({ reason: 'test' }).expect(200), friendsOnly);
  await change(() => api.delete('/api/users/me').set(who.auth).send({ password: 'password' }).expect(200), friendsOnly);
  await change(() => createRoom(stranger), tablesOnly);
});

test('24 ids are read, 25 and other parameters are refused', async () => {
  const viewer = await register();
  const room = await createRoom(await register());
  const ids = [...Array.from({ length: 23 }, () => crypto.randomUUID()), room.id];
  expect((await hallSeating(viewer, ids)).tables.map(row => row.roomId)).toEqual([room.id]);
  for (const url of [seatingUrl([...ids, crypto.randomUUID()]), seatingUrl([]), seatingUrl(['nope']),
    seatingUrl([room.id]) + '&page=1', '/api/rooms/hall-seating?roomId[]=' + room.id])
    expect((await api.get(url).set(viewer.auth).expect(400)).body.code).toBe('INVALID_INPUT');
  await api.get(seatingUrl([room.id])).expect(401);
  await api.get('/api/rooms/hall-rooms').expect(401);
});

test('a failed database read gives 503 and clears that scope for the caller only', async () => {
  const viewer = await register(), other = await register();
  const room = await createRoom(await register());
  const mine = await watch(viewer), theirs = await watch(other);
  const cases = [
    ['tables', seatingUrl([room.id]), 'preview_enabled'],
    ['tables', '/api/rooms/hall-rooms', 'hall_table_placements'],
    ['friends', '/api/social/friends', 'user_follows'],
  ] as const;
  for (const [scope, url, table] of cases) {
    const before = mine.count(scope);
    const original = pg.Client.prototype.query as (...args: unknown[]) => unknown;
    const spy = vi.spyOn(pg.Client.prototype, 'query').mockImplementation(function (this: pg.Client, ...args: unknown[]) {
      if (String(args[0]).includes(table)) return Promise.reject(new Error('down')) as never;
      return original.apply(this, args) as never;
    });
    try {
      const res = await api.get(url).set(viewer.auth).expect(503).expect('Cache-Control', 'private, no-store');
      expect(res.body.code).toBe('HALL_UNAVAILABLE');
    } finally { spy.mockRestore(); }
    await grew(() => mine.count(scope), before);
  }
  expect(theirs.events).toEqual([]);
});

test('migration 0034 keeps tables with their rooms, and Down restores the trigger', async () => {
  const [up, down] = (await readFile(new URL('../../migrations/0034_hall_placements.sql', import.meta.url), 'utf8'))
    .split('-- Down Migration');
  const name = 'education_online_test_092_mig_' + crypto.randomUUID().replaceAll('-', '');
  const url = new URL(process.env.TEST_DATABASE_URL!);
  url.pathname = '/' + name;
  await db.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8'`);
  try {
    execFileSync('npm', ['run', 'db:migrate', '--', '33'], {
      cwd: new URL('../../', import.meta.url), env: { ...process.env, DATABASE_URL: url.toString() }, stdio: 'pipe',
    });
    const isolated = new pg.Client({ connectionString: url.toString() });
    await isolated.connect();
    try {
      for (let i = 0; i < 10; i++)
        await isolated.query(`INSERT INTO study_rooms (title,slug,created_at)
          VALUES ($1,$1,now()-make_interval(days=>$2))`, ['room-' + i, 10 - i]);
      const rows = async () => (await isolated.query(
        'SELECT r.slug,p.* FROM hall_table_placements p JOIN study_rooms r ON r.id=p.room_id ORDER BY r.slug')).rows;
      expect(await rows()).toHaveLength(10);
      await isolated.query(up);
      expect((await rows()).map(row => [row.slug, row.hall, row.map_version, row.anchor]))
        .toEqual(Array.from({ length: 8 }, (_, i) => ['room-' + i, 'library', 1, 'T' + (i + 1)]));
      const triggers = async () => (await isolated.query(
        "SELECT 1 FROM pg_trigger WHERE tgname='sync_hall_placement'")).rowCount;
      expect(await triggers()).toBe(0);
      await isolated.query(down);
      expect(await triggers()).toBe(1);
      expect((await rows()).map(row => row.anchor)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, null, null]);
      await isolated.query("UPDATE study_rooms SET status='archived' WHERE slug='room-0'");
      await isolated.query("INSERT INTO study_rooms (title,slug) VALUES ('later','later')");
      expect((await rows()).find(row => row.slug === 'later')?.anchor).toBe(1);
    } finally {
      await isolated.end();
    }
  } finally {
    await db.query('DROP DATABASE ' + name);
  }
}, 30_000);

test('093 a banned friend gets no Friends invalidation or location when a Public friend sits', async () => {
  const viewer = await register(), allowed = await register(), who = await named('Public Friend');
  const room = await newRoom();
  await consent(who, 'public');
  await befriend(viewer, who);
  await befriend(allowed, who);
  await db.query("INSERT INTO room_members (room_id,user_id,role,member_status) VALUES ($1,$2,'member','banned')",
    [room.id, viewer.user.id]);
  const banned = await watch(viewer, ['friends']), permitted = await watch(allowed, ['friends']);
  await join(who, room.id);
  await sit(who, room.id);
  await grew(() => permitted.count('friends'), 0);
  expect(await tables(allowed, who)).toEqual([{ roomId: room.id, title: room.title }]);
  expect(await tables(viewer, who)).toEqual([null]);
  expect((await hallSeating(viewer, [room.id])).tables).toEqual([]);
  expect(banned.count('friends')).toBe(0);
});

test('093 a departure overlapping a preview lock clears the last Friends location', async () => {
  const host = await register(), viewer = await register(), who = await named('Leaving Friend');
  const room = await createRoom(host);
  const hostTab = await sit(host, room.id);
  await consent(who, 'public');
  await befriend(viewer, who);
  await join(who, room.id);
  const tab = await sit(who, room.id);
  await settle();
  const observer = await watch(viewer, ['friends']);
  expect(await tables(viewer, who)).toEqual([{ roomId: room.id, title: room.title }]);

  const gate = hold(sql => sql.includes('SELECT * FROM study_rooms WHERE id = $1 LIMIT 1'), 'before');
  try {
    const leaving = leave(tab, room.id);
    await gate.held;
    expect(await leaving).toMatchObject({ ok: true });
    const locking = hostTab.timeout(5000).emitWithAck('room:preview:set',
      { roomId: room.id, requestId: crypto.randomUUID(), enabled: false });
    await vi.waitFor(async () => {
      const roomState = await db.query('SELECT preview_enabled FROM study_rooms WHERE id=$1', [room.id]);
      expect(roomState.rows[0].preview_enabled).toBe(false);
    });
    gate.release();
    expect(await locking).toMatchObject({ ok: true });
    await grew(() => observer.count('friends'), 0);
    expect(await tables(viewer, who)).toEqual([null]);
  } finally { gate.restore(); }
});

test('093 an already-ready tab joining with a different hold sends one tables invalidation', async () => {
  const host = await register(), viewer = await register(), who = await register();
  const room = await createRoom(host);
  await sit(host, room.id);
  await join(who, room.id);
  const tab = await sit(who, room.id);
  const old = await db.query('UPDATE session_participants SET left_at=now() WHERE user_id=$1 AND left_at IS NULL RETURNING id',
    [who.user.id]);
  expect(old.rowCount).toBe(1);

  const observer = await watch(viewer, ['tables']);
  const result = await tab.timeout(5000).emitWithAck('room:join', { roomId: room.id, requestId: crypto.randomUUID() });
  expect(result).toMatchObject({ ok: true });
  const current = await db.query('SELECT id FROM session_participants WHERE user_id=$1 AND left_at IS NULL', [who.user.id]);
  expect(current.rows[0].id).not.toBe(old.rows[0].id);
  await grew(() => observer.count('tables'), 0);
  expect(observer.count('tables')).toBe(1);
});

test('093 a replacement hold whose first rejoin fails is signalled once the retry succeeds', async () => {
  const host = await register(), viewer = await register(), who = await register();
  const room = await createRoom(host);
  await sit(host, room.id);
  await join(who, room.id);
  const tab = await sit(who, room.id);
  await db.query('UPDATE session_participants SET left_at=now() WHERE user_id=$1 AND left_at IS NULL', [who.user.id]);
  const observer = await watch(viewer, ['tables']);
  const rejoin = () => tab.timeout(5000).emitWithAck('room:join', { roomId: room.id, requestId: crypto.randomUUID() });

  const original = pg.Client.prototype.query as (...args: unknown[]) => Promise<unknown>;
  let confirms = 0;
  const spy = vi.spyOn(pg.Client.prototype, 'query').mockImplementation(function (this: pg.Client, ...args: unknown[]) {
    if (String(args[0]).includes('SET last_seen_at=greatest(clock_timestamp(),joined_at') && ++confirms === 1)
      return Promise.reject(new Error('confirm failed')) as never;
    return original.apply(this, args) as never;
  });
  try {
    expect(await rejoin()).toMatchObject({ ok: false });
  } finally { spy.mockRestore(); }
  // The failed rejoin detaches the tab, which is a departure of its own.
  await grew(() => observer.count('tables'), 0);
  expect(observer.count('tables')).toBe(1);
  expect(await rejoin()).toMatchObject({ ok: true });
  await grew(() => observer.count('tables'), 1);
  expect(observer.count('tables')).toBe(2);
});
