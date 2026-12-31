import pg from 'pg';
import { Socket } from 'socket.io';
import { expect, test, vi } from 'vitest';
import { restart, runJob } from '../helpers/boot.ts';
import { databaseUrl } from '../helpers/env.ts';
import { api, createRoom, db, register } from '../helpers/fixtures.ts';
import { addMember, createGroup, gurl } from '../helpers/groups.ts';
import { connect, waitFor } from '../helpers/socket.ts';

type Account = Awaited<ReturnType<typeof register>>;
const entries = '/api/library/entries/';
const post = (who: Account, roomId: string, body: object = {}) =>
  api.post(`/api/rooms/${roomId}/join`).set(who.auth).send(body);
const cancel = (who: Account, requestId: string) => api.delete(entries + requestId).set(who.auth);
const get = (who: Account, requestId: string) => api.get(entries + requestId).set(who.auth);
const sit = (tab: Awaited<ReturnType<typeof connect>>, roomId: string, body: object = {}) =>
  tab.timeout(5000).emitWithAck('room:join', { roomId, ...body });
const leave = (tab: Awaited<ReturnType<typeof connect>>, roomId: string) =>
  tab.timeout(5000).emitWithAck('room:leave', { roomId });

test('host creation reserves its chair atomically and is idempotent', async () => {
  const who = await register();
  const requestId = crypto.randomUUID();
  const create = (body: object) => api.post('/api/rooms').set(who.auth).send(body);
  const created = (await create({ title: 'Geometry', requestId }).expect(201)).body;
  expect(created.entry).toEqual({
    roomId: created.room.id, sessionId: created.room.activeSessionId, seatId: 's01',
    seatRevision: expect.any(Number), state: 'pending',
  });
  expect((await create({ title: 'Geometry', requestId }).expect(201)).body.entry).toEqual(created.entry);
  expect((await create({ title: 'Other', requestId }).expect(409)).body.code).toBe('INVALID_STATE');
  expect((await create({ title: 'Other' }).expect(409)).body.code).toBe('ALREADY_SEATED');
  const rooms = await db.query('SELECT id FROM study_rooms WHERE host_user_id=$1', [who.user.id]);
  expect(rooms.rows).toEqual([{ id: created.room.id }]);
});

test('one last chair and one room per account, with access checked first', async () => {
  const room = await createRoom(await register(), undefined, { maxCapacity: 2 });
  const a = await register(), b = await register();
  const results = await Promise.all([post(a, room.id), post(b, room.id)]);
  expect(results.map(x => x.status).sort()).toEqual([200, 409]);
  expect(results.find(x => x.status === 409)?.body.code).toBe('ROOM_FULL');
  expect(results.find(x => x.status === 200)?.body.entry.seatId).toBe('s02');
  const winner = results[0].status === 200 ? a : b;
  const other = await createRoom(await register());
  const hidden = await createRoom(await register(), undefined, { visibility: 'private' });
  expect((await post(winner, hidden.id).expect(403)).body.code).toBe('INVITE_REQUIRED');
  expect((await post(winner, other.id).expect(409)).body.code).toBe('ALREADY_SEATED');
  expect((await post(winner, room.id, { silent: true }).expect(409)).body.code).toBe('INVALID_STATE');
  const tab = await connect(winner.token);
  expect(await sit(tab, hidden.id)).toMatchObject({ code: 'INVITE_REQUIRED' });
  expect(await sit(tab, room.id)).toMatchObject({ ok: true });
});

test('owned attempts are bound, survive restart, and cancel independently', async () => {
  const a = await register(), b = await register();
  const room = await createRoom(await register());
  const other = await createRoom(await register());
  const first = crypto.randomUUID(), second = crypto.randomUUID();
  const reservation = (await post(a, room.id, { requestId: first }).expect(200)).body.entry;
  expect((await post(a, room.id, { requestId: second }).expect(200)).body.entry).toEqual(reservation);
  expect((await get(b, first).expect(404)).body.code).toBe('ENTRY_NOT_FOUND');
  await get(a, first).expect(200).expect('Cache-Control', 'private, no-store');
  expect((await post(a, other.id, { requestId: first }).expect(409)).body.code).toBe('INVALID_STATE');
  await cancel(a, first).expect(200, { ok: true, entry: { requestId: first, state: 'released' } });
  await restart();
  expect((await get(a, second).expect(200)).body.entry).toEqual({ requestId: second, ...reservation });
  const tab = await connect(a.token);
  const snapshot = waitFor(tab, 'room:snapshot');
  const joined = await sit(tab, room.id, { requestId: second });
  expect(joined).toMatchObject({ ok: true, data: { entryRequestId: second, seating: {
    roomId: room.id, sessionId: reservation.sessionId, seats: [
      { userId: a.user.id, seatId: reservation.seatId, connected: true },
    ],
  } } });
  expect(await snapshot).toEqual(joined.data);
  expect((await cancel(a, second).expect(200)).body.entry.state).toBe('seated');
  expect((await post(a, room.id, { requestId: first }).expect(409)).body.code).toBe('INVALID_STATE');
  const sibling = await connect(a.token);
  expect(await sit(sibling, room.id)).toMatchObject({ ok: true });
  expect(await leave(tab, room.id)).toEqual({ ok: true, data: { state: 'still_seated' } });
  expect(await leave(sibling, room.id)).toEqual({ ok: true, data: { state: 'released' } });
  await get(a, second).expect(200, { ok: true, entry: { requestId: second, state: 'released' } });
});

test('cancellation wins if adapter enrollment has not finished', async () => {
  const who = await register();
  const room = await createRoom(await register());
  const requestId = crypto.randomUUID();
  await post(who, room.id, { requestId }).expect(200);
  const tab = await connect(who.token);
  const enrolled = Promise.withResolvers<void>(), proceed = Promise.withResolvers<void>();
  const original = Socket.prototype.join;
  const spy = vi.spyOn(Socket.prototype, 'join').mockImplementation(async function (this: Socket, rooms) {
    if (this.id === tab.id && rooms === room.id) {
      enrolled.resolve();
      await proceed.promise;
    }
    await original.call(this, rooms);
  });
  const received = vi.fn();
  tab.on('room:snapshot', received);
  const joining = sit(tab, room.id, { requestId });
  try {
    await Promise.race([enrolled.promise, joining.then(() => { throw Error('Join skipped enrollment'); })]);
    await cancel(who, requestId).expect(200, { ok: true, entry: { requestId, state: 'released' } });
    proceed.resolve();
    expect(await joining).toMatchObject({ ok: false });
    expect(received).not.toHaveBeenCalled();
    const stays = await db.query('SELECT joined_at,left_at FROM session_participants WHERE user_id=$1', [who.user.id]);
    expect(stays.rows).toEqual([{ joined_at: expect.any(Date), left_at: stays.rows[0].joined_at }]);
  } finally {
    proceed.resolve();
    await joining.catch(() => {});
    spy.mockRestore();
  }
});

test('early cancellation and expiry prevent delayed retries without a sweep', async () => {
  const who = await register();
  const room = await createRoom(await register());
  const cancelled = crypto.randomUUID(), stale = crypto.randomUUID();
  await cancel(who, cancelled).expect(200);
  expect((await post(who, room.id, { requestId: cancelled }).expect(409)).body.code).toBe('INVALID_STATE');
  await post(who, room.id, { requestId: stale }).expect(200);
  await db.query(`UPDATE session_participants SET joined_at=joined_at-interval '31 seconds',
    last_seen_at=last_seen_at-interval '31 seconds' WHERE user_id=$1`, [who.user.id]);
  await get(who, stale).expect(200, { ok: true, entry: { requestId: stale, state: 'released' } });
  expect((await post(who, room.id, { requestId: stale }).expect(409)).body.code).toBe('INVALID_STATE');
  const fresh = crypto.randomUUID();
  await post(who, room.id, { requestId: fresh }).expect(200);
  await api.post(`/api/rooms/${room.id}/leave`).set(who.auth).send({ sessionId: room.activeSessionId }).expect(200);
  expect((await get(who, fresh).expect(200)).body.entry.state).toBe('pending');
});

test('kick releases seating, preserves the other occupants, and permits a fresh visit after re-admission', async () => {
  const host = await register(), guest = await register();
  const room = await createRoom(host);
  const requestId = crypto.randomUUID();
  await post(guest, room.id, { requestId }).expect(200);
  const tab = await connect(guest.token);
  expect(await sit(tab, room.id, { requestId })).toMatchObject({ ok: true });
  await api.patch(`/api/rooms/${room.id}/members/${guest.user.id}`).set(host.auth).send({ action: 'kick' }).expect(200);
  await runJob('attendance');
  await get(guest, requestId).expect(200, { ok: true, entry: { requestId, state: 'released' } });
  expect((await api.get(`/api/rooms/${room.id}/preview`).set(guest.auth).expect(200)).body.preview.previewEnabled).toBe(true);
  await post(guest, room.id, { requestId: crypto.randomUUID() }).expect(200);
});

test('cutover ranks legacy stays deterministically, enforces both unique keys, and rolls back schema', async () => {
  const { readFile } = await import('node:fs/promises');
  const { execFileSync } = await import('node:child_process');
  const { default: pg } = await import('pg');
  const migration = await readFile(new URL('../../migrations/0033_hall_seats.sql', import.meta.url), 'utf8');
  const [up, down] = migration.split('-- Down Migration');
  expect(down?.trim()).toBeTruthy();
  const name = 'education_online_test_cutover_' + crypto.randomUUID().replaceAll('-', '');
  const url = new URL(process.env.TEST_DATABASE_URL!);
  url.pathname = '/' + name;
  await db.query('CREATE DATABASE ' + name);
  try {
    execFileSync('npm', ['run', 'db:migrate', '--', '32'], {
      cwd: new URL('../../', import.meta.url), env: { ...process.env, DATABASE_URL: url.toString() }, stdio: 'pipe',
    });
    const isolated = new pg.Client({ connectionString: url.toString() });
    await isolated.connect();
    try {
      const { rows: applied } = await isolated.query('SELECT name FROM public.pgmigrations ORDER BY id');
      expect(applied.map(row => row.name.slice(0, 4)))
        .toEqual(Array.from({ length: 32 }, (_, i) => String(i + 1).padStart(4, '0')));
      expect((await isolated.query("SELECT to_regclass('room_entry_attempts') AS relation")).rows[0].relation).toBeNull();
      const users = Array.from({ length: 4 }, () => crypto.randomUUID());
      const rooms = Array.from({ length: 3 }, () => crypto.randomUUID());
      const sessions = Array.from({ length: 3 }, () => crypto.randomUUID());
      const stays = Array.from({ length: 5 }, () => crypto.randomUUID());
      const fixture = [
        [0, 0, 14, 14], [0, 1, 13, 1], [1, 1, 12, 4], [2, 1, 11, 3], [3, 2, 40, 35],
      ];
      for (const id of users) await isolated.query('INSERT INTO users (id,email) VALUES ($1,$2)', [id, id + '@example.test']);
      for (const [i, id] of rooms.entries()) {
        await isolated.query('INSERT INTO study_rooms (id,title,slug,max_capacity,host_user_id) VALUES ($1,$2,$2,2,$3)',
          [id, 'room-' + i, users[i]]);
        await isolated.query("INSERT INTO room_sessions (id,room_id,started_at) VALUES ($1,$2,now()-interval '2 minutes')",
          [sessions[i], id]);
      }
      for (const [i, [u, r, joined, seen]] of fixture.entries()) {
        await isolated.query("INSERT INTO room_members (room_id,user_id,role) VALUES ($1,$2,$3)",
          [rooms[r], users[u], u === 2 ? 'host' : 'moderator']);
        await isolated.query(`INSERT INTO session_participants
          (id,session_id,user_id,joined_at,last_seen_at,participation_role,focus_minutes)
          VALUES ($1,$2,$3,now()-$4*interval '1 second',now()-$5*interval '1 second',$6,7)`,
        [stays[i], sessions[r], users[u], joined, seen, u === 2 ? 'host' : 'viewer']);
      }
      const due = crypto.randomUUID();
      await isolated.query(`INSERT INTO pomodoro_cycles
        (id,room_id,session_id,started_by_user_id,cycle_type,duration_minutes,started_at,ends_at)
        VALUES ($1,$2,$3,$4,'focus',1,now()-interval '90 seconds',now()-interval '30 seconds')`,
      [due, rooms[2], sessions[2], users[3]]);
      await isolated.query("INSERT INTO pomodoro_segments(cycle_id,started_at) VALUES ($1,now()-interval '90 seconds')", [due]);
      // What the runtime writers would have recorded for the same stays, sessions and cycle.
      const expectedEvents = async () => {
        const at = (value: Date) => value.toISOString();
        const left = (await isolated.query(`SELECT p.session_id,s.room_id,p.user_id,p.joined_at,p.left_at
          FROM session_participants p JOIN room_sessions s ON s.id=p.session_id WHERE p.left_at IS NOT NULL`)).rows;
        const ended = (await isolated.query('SELECT id,room_id,ended_at FROM room_sessions WHERE ended_at IS NOT NULL')).rows;
        const cycle = (await isolated.query('SELECT * FROM pomodoro_cycles WHERE id=$1', [due])).rows[0];
        expect(cycle).toMatchObject({ sync_status: 'completed', ended_at: cycle.ends_at });
        return [
          { type: 'focus.completed', room_id: rooms[2], session_id: sessions[2], user_id: null,
            payload: { cycleId: due, startedAt: at(cycle.started_at), endedAt: at(cycle.ended_at) } },
          ...left.map(row => ({ type: 'session.left', room_id: row.room_id, session_id: row.session_id,
            user_id: row.user_id, payload: { joinedAt: at(row.joined_at), leftAt: at(row.left_at) } })),
          ...ended.map(row => ({ type: 'session.ended', room_id: row.room_id, session_id: row.id, user_id: null,
            payload: { endedAt: at(row.ended_at) } })),
        ];
      };
      const check = () => isolated.query(`SELECT id, left_at=last_seen_at AS closed_at_stamp,
        participation_role,focus_minutes FROM session_participants ORDER BY id`);
      let first: unknown;
      for (let pass = 0; pass < 2; pass++) {
        await isolated.query('BEGIN');
        try {
          await isolated.query(up);
          const { rows } = await check();
          expect(rows.filter(row => row.closed_at_stamp === null).map(row => row.id).sort())
            .toEqual([stays[1], stays[2]].sort());
          expect(rows.filter(row => row.closed_at_stamp).map(row => row.id).sort())
            .toEqual([stays[0], stays[3], stays[4]].sort());
          expect(rows.every(row => row.focus_minutes === 7)).toBe(true);
          expect(rows.find(row => row.id === stays[3]).participation_role).toBe('host');
          if (pass === 0) first = rows;
          else expect(rows).toEqual(first);
          const events = (await isolated.query(
            'SELECT type,room_id,session_id,user_id,payload FROM domain_events ORDER BY id')).rows;
          const expected = await expectedEvents();
          expect(expected.map(event => event.type).filter(type => type !== 'session.left'))
            .toEqual(['focus.completed', 'session.ended', 'session.ended']);
          expect(events).toHaveLength(expected.length);
          expect(events).toEqual(expect.arrayContaining(expected));
          expect(events[0].type).toBe('focus.completed');
          const rejected = async (session: string, room: string, user: string, seat: number) => {
            await isolated.query('SAVEPOINT duplicate');
            try {
              await expect(isolated.query(`INSERT INTO session_participants
                (session_id,room_id,user_id,seat_number) VALUES ($1,$2,$3,$4)`,
              [session, room, user, seat])).rejects.toMatchObject({ code: '23505' });
            } finally {
              await isolated.query('ROLLBACK TO SAVEPOINT duplicate');
            }
          };
          await rejected(sessions[2], rooms[2], users[0], 1);
          await rejected(sessions[1], rooms[1], users[2], 1);
          await isolated.query(down);
          expect((await isolated.query("SELECT to_regclass('room_entry_attempts') AS relation")).rows[0].relation).toBeNull();
        } finally {
          await isolated.query('ROLLBACK');
        }
      }
    } finally {
      await isolated.end();
    }
  } finally {
    await db.query('DROP DATABASE ' + name);
  }
}, 30_000);

test('creating a room while seated writes no room, membership, session or seat', async () => {
  const who = await register();
  const room = await createRoom(await register());
  await post(who, room.id).expect(200);
  const counts = async () => (await db.query(`SELECT
    (SELECT count(*) FROM study_rooms)::int AS rooms, (SELECT count(*) FROM room_members)::int AS members,
    (SELECT count(*) FROM room_sessions)::int AS sessions, (SELECT count(*) FROM session_participants)::int AS seats`)).rows[0];
  const before = await counts();
  expect((await api.post('/api/rooms').set(who.auth).send({ title: 'Second' }).expect(409)).body.code)
    .toBe('ALREADY_SEATED');
  expect(await counts()).toEqual(before);
});

const stays = async (who: Account) => (await db.query<{ id: string; left_at: Date | null; last_seen_at: Date }>(
  'SELECT id,left_at,last_seen_at FROM session_participants WHERE user_id=$1 ORDER BY joined_at', [who.user.id])).rows;
type Seating = { seatRevision: number; seats: { userId: string; connected: boolean }[] };

/** A host and a guest in the two chairs of one room, each ready on one tab. */
async function pair(capacity = 2) {
  const host = await register(), guest = await register();
  const room = await createRoom(host, undefined, { maxCapacity: capacity });
  const hostTab = await connect(host.token);
  await sit(hostTab, room.id);
  const requestId = crypto.randomUUID();
  await post(guest, room.id, { requestId }).expect(200);
  const guestTab = await connect(guest.token);
  expect(await sit(guestTab, room.id, { requestId })).toMatchObject({ ok: true });
  return { host, guest, room, hostTab, guestTab, requestId };
}

/** The next seat list the observer gets that satisfies the check. */
function seating(tab: Awaited<ReturnType<typeof connect>>, check: (value: Seating) => boolean) {
  return new Promise<Seating>(resolve => {
    const receive = (value: Seating) => {
      if (!check(value)) return;
      tab.off('room:seating', receive);
      resolve(value);
    };
    tab.on('room:seating', receive);
  });
}

test.each([[29, 'seated', 409], [30, 'released', 200], [31, 'released', 200]])(
  'a dropped seat read %i seconds after its last presence is %s', async (seconds, state, status) => {
    const { guest, room, hostTab, guestTab, requestId } = await pair();
    const dropped = seating(hostTab, value => value.seats.some(seat => !seat.connected));
    guestTab.disconnect();
    await dropped;
    await db.query(`UPDATE session_participants SET joined_at=clock_timestamp()-interval '60 seconds',
      last_seen_at=clock_timestamp()-make_interval(secs=>$2) WHERE user_id=$1`, [guest.user.id, seconds]);
    expect((await get(guest, requestId).expect(200)).body.entry.state).toBe(state);
    await post(await register(), room.id).expect(status as number);
  });

test('a heartbeat that lands after release neither revives the seat nor touches the replacement', async () => {
  const { guest, room, guestTab } = await pair(3);
  const held = Promise.withResolvers<void>(), proceed = Promise.withResolvers<void>();
  const original = pg.Client.prototype.query as (...args: unknown[]) => unknown;
  let paused = false;
  const spy = vi.spyOn(pg.Client.prototype, 'query').mockImplementation(function (this: pg.Client, ...args: unknown[]) {
    if (paused || !String(args[0]).includes('WITH visible AS')) return original.apply(this, args) as never;
    paused = true;
    held.resolve();
    return proceed.promise.then(() => original.apply(this, args)) as never;
  });
  try {
    const beat = runJob('attendance');
    await held.promise;
    expect(await leave(guestTab, room.id)).toEqual({ ok: true, data: { state: 'released' } });
    await post(guest, room.id, { requestId: crypto.randomUUID() }).expect(200);
    const before = await stays(guest);
    expect(before.map(stay => stay.left_at === null)).toEqual([false, true]);
    proceed.resolve();
    await beat;
    expect(await stays(guest)).toEqual(before);
  } finally {
    proceed.resolve();
    spy.mockRestore();
  }
});

test('a lost leave ack is resolved by the owned entry, and a repeated leave does nothing more', async () => {
  const { guest, room, hostTab, guestTab, requestId } = await pair();
  const gone = seating(hostTab, value => value.seats.length === 1);
  guestTab.emit('room:leave', { roomId: room.id }); // no ack requested
  const released = await gone;
  await get(guest, requestId).expect(200, { ok: true, entry: { requestId, state: 'released' } });
  const before = await stays(guest);
  expect(await leave(guestTab, room.id)).toMatchObject({ ok: false, code: 'NOT_IN_ROOM' });
  expect(await stays(guest)).toEqual(before);
  const fresh = await connect(guest.token);
  expect(await leave(fresh, room.id)).toMatchObject({ ok: false, code: 'NOT_IN_ROOM' });
  const back = await sit(fresh, room.id);
  expect(back.data.seating.seatRevision).toBeGreaterThan(released.seatRevision);
  expect(await leave(guestTab, room.id)).toMatchObject({ ok: false, code: 'NOT_IN_ROOM' });
  expect((await stays(guest)).map(stay => stay.left_at === null)).toEqual([false, true]);
});

test('a peer admission that aborts after another tab left settles the hold', async () => {
  const { guest, room, hostTab, guestTab, requestId } = await pair();
  const second = await connect(guest.token);
  const enrolled = Promise.withResolvers<Socket>(), proceed = Promise.withResolvers<void>();
  const original = Socket.prototype.join;
  const spy = vi.spyOn(Socket.prototype, 'join').mockImplementation(async function (this: Socket, rooms) {
    if (this.id === second.id && rooms === room.id) {
      enrolled.resolve(this);
      await proceed.promise;
    }
    await original.call(this, rooms);
  });
  try {
    second.emit('room:join', { roomId: room.id });
    const server = await enrolled.promise;
    expect(await leave(guestTab, room.id)).toEqual({ ok: true, data: { state: 'still_seated' } });
    const dropped = new Promise(resolve => server.once('disconnect', resolve));
    const gone = seating(hostTab, value => value.seats.length === 1);
    second.disconnect();
    await dropped;
    proceed.resolve();
    await gone;
    await get(guest, requestId).expect(200, { ok: true, entry: { requestId, state: 'released' } });
    expect((await stays(guest)).map(stay => stay.left_at === null)).toEqual([false]);
  } finally {
    proceed.resolve();
    spy.mockRestore();
  }
});

test('suspension releases the seat and removes the sockets from the room', async () => {
  const { guest, room, hostTab, guestTab, requestId } = await pair();
  const admin = await register();
  await db.query("UPDATE users SET role='admin' WHERE id=$1", [admin.user.id]);
  const seen = vi.fn();
  const gone = seating(hostTab, value => value.seats.length === 1);
  await api.put('/api/admin/users/' + guest.user.id + '/suspension').set(admin.auth)
    .send({ until: new Date(Date.now() + 86_400_000).toISOString(), reason: 'spam' }).expect(200);
  await gone;
  expect((await stays(guest)).map(stay => stay.left_at === null)).toEqual([false]);
  expect((await get(guest, requestId).expect(403)).body.code).toBe('SUSPENDED');
  guestTab.on('room:phase:changed', seen);
  const heard = waitFor(hostTab, 'room:phase:changed');
  await hostTab.timeout(5000).emitWithAck('room:phase:set', { roomId: room.id, phase: 'DISCUSSION' });
  await heard;
  // A reply on the guest's own connection proves anything sent to it before has arrived.
  if (guestTab.connected) await guestTab.timeout(5000).emitWithAck('hall:sync', { scopes: [] });
  expect(seen).not.toHaveBeenCalled();
});

test('a room turned private keeps its seated member and removes the Watch visitor', async () => {
  const { guest, room, hostTab, guestTab, requestId } = await pair();
  const visitor = await connect((await register()).token);
  expect(await sit(visitor, room.id, { lurk: true })).toMatchObject({ ok: true });
  const ended = waitFor(visitor, 'room:watch-ended');
  await db.query("UPDATE study_rooms SET visibility='private' WHERE id=$1", [room.id]);
  await runJob('watch');
  expect(await ended).toEqual({ roomId: room.id });
  expect((await get(guest, requestId).expect(200)).body.entry.state).toBe('seated');
  expect(await sit(guestTab, room.id)).toMatchObject({ ok: true, data: { seating: { seats: [
    { userId: expect.any(String) }, { userId: guest.user.id, connected: true },
  ] } } });
  expect(await sit(visitor, room.id, { lurk: true })).toMatchObject({ code: 'INVITE_REQUIRED' });
  expect(await sit(hostTab, room.id)).toMatchObject({ ok: true });
});

test('group and invite entry take one seat under the same conflicts and capacity', async () => {
  const owner = await register();
  const group = await createGroup(owner, 'Chairs');
  const member = await addMember(group.id, owner), late = await addMember(group.id, owner);
  const groupRoom = (await api.post(gurl(group.id, '/room')).set(owner.auth).expect(201)).body.room.id as string;
  expect(await stays(owner)).toEqual([]); // opening the group room takes no chair
  await db.query('UPDATE study_rooms SET max_capacity=2 WHERE id=$1', [groupRoom]);
  const host = await register();
  const invited = await createRoom(host, undefined, { visibility: 'private', maxCapacity: 2 });
  const code = (await api.post(`/api/rooms/${invited.id}/invites`).set(host.auth).expect(201)).body.invite.code;
  const members = async (roomId: string, who: Account) =>
    (await db.query('SELECT 1 FROM room_members WHERE room_id=$1 AND user_id=$2', [roomId, who.user.id])).rowCount;

  await post(member, groupRoom).expect(200);
  expect((await post(member, invited.id, { inviteCode: code }).expect(409)).body.code).toBe('ALREADY_SEATED');
  expect(await members(invited.id, member)).toBe(0);
  const tab = await connect(member.token);
  // A socket entry takes no invite code, so access fails first and no conflict is disclosed.
  expect(await sit(tab, invited.id, { inviteCode: code })).toMatchObject({ code: 'INVITE_REQUIRED' });

  await post(owner, groupRoom).expect(200);
  expect((await post(late, groupRoom).expect(409)).body.code).toBe('ROOM_FULL');
  expect(await members(groupRoom, late)).toBe(0);
  expect((await post(host, groupRoom).expect(403)).body.code).toBe('INVITE_REQUIRED');

  const guest = await register(), extra = await register();
  await post(guest, invited.id, { inviteCode: code }).expect(200);
  expect((await post(extra, invited.id, { inviteCode: code }).expect(409)).body.code).toBe('ROOM_FULL');
  expect(await members(invited.id, extra)).toBe(0);
});

test('the database refuses a chair above capacity or outside s01-s20', async () => {
  const small = await register(), large = await register();
  await createRoom(small, undefined, { maxCapacity: 2 });
  await createRoom(large, undefined, { maxCapacity: 20 });
  const move = (who: Account, chair: number) => db.query(
    'UPDATE session_participants SET seat_number=$2 WHERE user_id=$1 AND left_at IS NULL', [who.user.id, chair]);
  await expect(move(small, 3)).rejects.toMatchObject({ code: '23514' });
  await expect(move(large, 0)).rejects.toMatchObject({ code: '23514' });
  await expect(move(large, 21)).rejects.toMatchObject({ code: '23514' });
  await move(small, 2);
  await move(large, 20);
});

test('deleting an account sends the remaining seat its new list', async () => {
  const { host, guest, hostTab } = await pair();
  const gone = seating(hostTab, value => value.seats.length === 1);
  await api.delete('/api/users/me').set(guest.auth).send({ password: guest.credentials.password }).expect(200);
  expect((await gone).seats).toMatchObject([{ userId: host.user.id }]);
});

test('an appearance save and a host handover to the same seated account do not deadlock', async () => {
  const { guest, room } = await pair();
  const look = (await api.get('/api/users/hall-preferences').set(guest.auth).expect(200)).body.look;
  const holder = new pg.Client({ connectionString: databaseUrl });
  await holder.connect();
  try {
    // The room lock first, as account deletion takes it before passing the room on.
    await holder.query('BEGIN');
    await holder.query('SELECT id FROM study_rooms WHERE id=$1 FOR NO KEY UPDATE', [room.id]);
    const saving = api.put('/api/users/hall-appearance').set(guest.auth).send({
      catalogVersion: 1, expectedRevision: look.revision, appearance: { ...look.appearance, hair: 'Curly' },
    }).then(response => response.status);
    await vi.waitFor(async () => expect((await db.query(`SELECT 1 FROM pg_stat_activity
      WHERE datname=current_database() AND wait_event_type='Lock'`)).rowCount).toBeGreaterThan(0));
    // The new host is a foreign key to the saver's user row.
    await holder.query('UPDATE study_rooms SET host_user_id=$2 WHERE id=$1', [room.id, guest.user.id]);
    await holder.query('COMMIT');
    expect(await saving).toBe(200);
  } finally {
    await holder.end();
  }
});

test('a first seated join loses nothing that happens while it is being admitted', async () => {
  const { room, hostTab } = await pair(3);
  const late = await register();
  await post(late, room.id).expect(200);
  await hostTab.timeout(5000).emitWithAck('room:phase:set', { roomId: room.id, phase: 'DISCUSSION' });
  const tab = await connect(late.token);
  const chat = vi.fn(), timer = vi.fn(), snapshot = vi.fn();
  tab.on('chat:new', chat).on('pomodoro:sync', timer).on('room:snapshot', snapshot);
  const held = Promise.withResolvers<void>(), proceed = Promise.withResolvers<void>();
  const original = pg.Client.prototype.query as (...args: unknown[]) => unknown;
  let paused = false;
  // Confirmation runs after the room state has been read.
  const spy = vi.spyOn(pg.Client.prototype, 'query').mockImplementation(function (this: pg.Client, ...args: unknown[]) {
    if (paused || !String(args[0]).includes("joined_at+interval '1 microsecond'")) {
      return original.apply(this, args) as never;
    }
    paused = true;
    held.resolve();
    return proceed.promise.then(() => original.apply(this, args)) as never;
  });
  try {
    const joining = sit(tab, room.id);
    await held.promise;
    const sessionId = room.activeSessionId;
    expect(await hostTab.timeout(5000).emitWithAck('chat:send', { roomId: room.id, sessionId, body: 'during' }))
      .toMatchObject({ ok: true });
    expect(await hostTab.timeout(5000).emitWithAck('pomodoro:start', { roomId: room.id, sessionId }))
      .toMatchObject({ ok: true });
    expect(chat).not.toHaveBeenCalled(); // nothing before readiness
    proceed.resolve();
    const joined = await joining;
    expect(joined).toMatchObject({ ok: true });
    await tab.timeout(5000).emitWithAck('hall:sync', { scopes: [] });
    const bodies = [...joined.data.messages, ...chat.mock.calls.map(call => call[0])].map(m => m.body);
    expect(bodies).toContain('during');
    expect(joined.data.timer ?? timer.mock.lastCall?.[0]).toMatchObject({ status: 'running' });
    expect(snapshot).toHaveBeenCalledTimes(1);
  } finally {
    proceed.resolve();
    spy.mockRestore();
  }
});

test('a deferred leave is forgotten once another ready tab keeps the chair', async () => {
  const { guest, room, hostTab, guestTab } = await pair();
  const second = await connect(guest.token);
  await sit(second, room.id);
  expect(await leave(guestTab, room.id)).toEqual({ ok: true, data: { state: 'still_seated' } });
  const dropped = seating(hostTab, value => value.seats.some(seat => !seat.connected));
  second.disconnect();
  await dropped;
  // The reconnect aborts inside the grace period.
  const again = await connect(guest.token);
  const enrolled = Promise.withResolvers<Socket>(), proceed = Promise.withResolvers<void>();
  const original = Socket.prototype.join;
  const spy = vi.spyOn(Socket.prototype, 'join').mockImplementation(async function (this: Socket, rooms) {
    if (this.id === again.id && rooms === room.id) {
      enrolled.resolve(this);
      await proceed.promise;
    }
    await original.call(this, rooms);
  });
  try {
    again.emit('room:join', { roomId: room.id });
    const server = await enrolled.promise;
    const gone = new Promise(resolve => server.once('disconnect', resolve));
    again.disconnect();
    await gone;
    proceed.resolve();
    // The aborted join has been cleaned up; the restart drains its queued work.
    await vi.waitFor(() => expect(server.data.roomId).toBeNull());
    await restart();
    expect((await stays(guest)).map(stay => stay.left_at)).toEqual([null]);
  } finally {
    proceed.resolve();
    spy.mockRestore();
  }
});

test('entry attempts keep a digest of the input, never the invite code or room text', async () => {
  const who = await register(), owner = await register();
  const hidden = await createRoom(owner, undefined, { visibility: 'private' });
  const code = (await api.post(`/api/rooms/${hidden.id}/invites`).set(owner.auth).expect(201)).body.invite.code;
  const requestId = crypto.randomUUID();
  await post(who, hidden.id, { requestId, inviteCode: code }).expect(200);
  await post(who, hidden.id, { requestId, inviteCode: code }).expect(200);
  const maker = await register(), made = crypto.randomUUID();
  const body = { title: 'Secret plans', description: 'Private notes', requestId: made };
  await api.post('/api/rooms').set(maker.auth).send(body).expect(201);
  await api.post('/api/rooms').set(maker.auth).send(body).expect(201);
  const rows = (await db.query('SELECT input FROM room_entry_attempts WHERE request_id=ANY($1)', [[requestId, made]])).rows;
  expect(rows).toHaveLength(2);
  for (const { input } of rows) expect(input).toMatch(/^[0-9a-f]{64}$/);
});

const ageHold = (who: Account) => db.query(`UPDATE session_participants SET joined_at=joined_at-interval '40 seconds',
  last_seen_at=last_seen_at-interval '31 seconds' WHERE user_id=$1 AND left_at IS NULL`, [who.user.id]);

test('a heartbeat never renews a hold without a ready connected visit', async () => {
  const who = await register();
  const room = await createRoom(await register());
  await post(who, room.id, { requestId: crypto.randomUUID() }).expect(200);
  await ageHold(who);
  const seen = (await stays(who))[0].last_seen_at;
  await runJob('attendance');
  expect((await stays(who))[0]).toEqual(expect.objectContaining({ left_at: seen, last_seen_at: seen }));
});

test('a connected tab whose expired chair is reclaimed by an admission is told and not revived', async () => {
  const { guest, room, guestTab } = await pair();
  await ageHold(guest);
  const seen = (await stays(guest))[0].last_seen_at;
  const told = waitFor(guestTab, 'participant:left');
  await post(await register(), room.id, { requestId: crypto.randomUUID() }).expect(200);
  expect(await told).toEqual({ roomId: room.id, userId: guest.user.id });
  expect(await guestTab.timeout(5000).emitWithAck('participant:status', {
    roomId: room.id, sessionId: room.activeSessionId, status: 'reading',
  })).toMatchObject({ ok: false, code: 'NOT_IN_ROOM' });
  await runJob('attendance');
  expect((await stays(guest)).map(stay => [stay.left_at, stay.last_seen_at])).toEqual([[seen, seen]]);
});
