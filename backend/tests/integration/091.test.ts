import { Socket } from 'socket.io';
import { expect, test, vi } from 'vitest';
import { restart, runJob } from '../helpers/boot.ts';
import { api, createRoom, db, register } from '../helpers/fixtures.ts';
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
