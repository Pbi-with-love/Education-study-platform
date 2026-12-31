import { expect, test, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import type { LiveParticipant, RoomSnapshot } from '@nexus/contracts';
import { createRoom, db, register, vacate } from '../../helpers/fixtures.ts';
import { connect, setup, waitFor } from '../../helpers/socket.ts';

const stale = { status: 'coding', studyPresence: { availability: 'focusing', activity: 'Coding' } };

function send(socket: Socket, event: 'room:join' | 'participant:status', payload: object) {
  return socket.timeout(5000).emitWithAck(event, payload);
}

function presence({ status, studyPresence }: LiveParticipant) {
  return { status, studyPresence };
}

function member(snapshot: RoomSnapshot, userId: string) {
  const tile = snapshot.participants.find((p) => p.userId === userId);
  expect(tile).toBeDefined();
  return tile!;
}

async function changePresence(
  socket: Socket, observer: Socket, ids: { roomId: string }, userId: string, change: object, expected: object,
) {
  const updates = vi.fn<(update: { roomId: string; participant: LiveParticipant }) => void>();
  observer.on('participant:updated', updates);
  try {
    expect(await send(socket, 'participant:status', { ...ids, ...change })).toMatchObject({ ok: true });
    await vi.waitFor(() => {
      expect(updates.mock.calls.map(([update]) => ({
        roomId: update.roomId, userId: update.participant.userId, ...presence(update.participant),
      }))).toContainEqual({ roomId: ids.roomId, userId, ...expected });
    });
  } finally {
    observer.off('participant:updated', updates);
  }
}

async function disconnect(socket: Socket, observer: Socket, userId: string) {
  const update = waitFor<{ participant: LiveParticipant }>(observer, 'participant:updated');
  socket.disconnect();
  const { participant } = await update;
  expect(participant).toMatchObject({ userId });
  return participant;
}

test.each([
  { name: 'modern clear', change: { status: 'stuck', studyPresence: { availability: 'break' } },
    expected: { status: 'reading', studyPresence: { availability: 'break' } } },
  { name: 'legacy status-only clear', change: { status: 'stuck' },
    expected: { status: 'stuck', studyPresence: undefined } },
])('stale reconnect respects a $name in snapshots and room updates', async ({ change, expected }) => {
  const { account, host, guest, ids } = await setup();
  const userId = account.user.id;
  const tab = await connect(account.token);
  const [, joined] = await Promise.all([waitFor(guest, 'room:presence'), send(tab, 'room:join', ids)]);
  expect(joined).toMatchObject({ ok: true });
  await changePresence(host, guest, ids, userId, stale, stale);
  expect(presence(await disconnect(host, guest, userId))).toEqual(stale);
  await changePresence(tab, guest, ids, userId, change, expected);

  const returning = await connect(account.token);
  const [emitted, observed, ack] = await Promise.all([
    waitFor<RoomSnapshot>(returning, 'room:snapshot'),
    waitFor<{ participant: LiveParticipant }>(guest, 'participant:updated'),
    send(returning, 'room:join', { ...ids, ...stale }),
  ]);
  expect(ack.ok).toBe(true);
  expect(emitted).toEqual(ack.data);
  const view = await send(guest, 'room:join', ids);
  expect(view.ok).toBe(true);
  const remaining = await disconnect(returning, guest, userId);
  expect(remaining.socketId).toBe(tab.id);
  expect({
    acknowledged: presence(member(ack.data, userId)),
    emitted: presence(member(emitted, userId)),
    update: presence(observed.participant),
    observer: presence(member(view.data, userId)),
    remaining: presence(remaining),
  }).toEqual({
    acknowledged: expected, emitted: expected, update: expected, observer: expected, remaining: expected,
  });
});

test('a live update during the snapshot read wins over stale reconnect input', async () => {
  const { account, host, ids } = await setup();
  expect(await send(host, 'participant:status', { ...ids, ...stale })).toMatchObject({ ok: true });
  const tab = await connect(account.token);
  const newer = { status: 'stuck', studyPresence: { availability: 'need_help', activity: 'Reviewing graphs' } };
  const locker = await db.connect();
  const { rows: [{ pid }] } = await locker.query('SELECT pg_backend_pid() AS pid');
  await locker.query('BEGIN');
  const updateDuringRead = async () => {
    try {
      await vi.waitFor(async () => {
        const blocked = await db.query(
          'SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)) AND query LIKE $2',
          [pid, '%room_messages%'],
        );
        expect(blocked.rowCount).toBeGreaterThan(0);
      });
      expect(await send(host, 'participant:status', { ...ids, ...newer })).toMatchObject({ ok: true });
    } finally {
      await locker.query('ROLLBACK');
      locker.release();
    }
  };
  await locker.query('LOCK TABLE room_messages IN ACCESS EXCLUSIVE MODE');
  const [ack] = await Promise.all([send(tab, 'room:join', { ...ids, ...stale }), updateDuringRead()]);
  expect(ack.ok).toBe(true);
  expect(presence(member(ack.data, account.user.id))).toEqual(newer);
});

test('solo recovery ignores lurkers, other rooms and users and keeps repeat and explicit update behavior', async () => {
  const { account, host, guest, ids } = await setup();
  const otherOwner = await register();
  const other = await createRoom(otherOwner);
  const otherTab = await connect(otherOwner.token);
  const unrelated = { status: 'stuck', studyPresence: { availability: 'need_help', activity: 'Unrelated' } };
  expect(await send(otherTab, 'room:join', { roomId: other.id, ...unrelated })).toMatchObject({ ok: true });
  expect(await send(guest, 'participant:status', { ...ids, ...unrelated })).toMatchObject({ ok: true });
  await changePresence(host, guest, ids, account.user.id, stale, stale);
  expect((await disconnect(host, guest, account.user.id)).connected).toBe(false);

  await vacate(account); // the chair held in grace excludes Watch (091)
  const lurker = await connect(account.token);
  expect(await send(lurker, 'room:join', { ...ids, lurk: true, ...unrelated })).toMatchObject({ ok: true });
  await lurker.emitWithAck('room:leave', ids);
  const tab = await connect(account.token);
  const join = async (extra = {}) => {
    const ack = await send(tab, 'room:join', { ...ids, ...extra });
    expect(ack.ok).toBe(true);
    return presence(member(ack.data, account.user.id));
  };
  expect(await join(stale)).toEqual(stale);
  expect(await join()).toEqual(stale);
  expect(await send(tab, 'room:join', { ...ids, studyPresence: { availability: 'break', activity: ' ' } }))
    .toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  expect(await join()).toEqual(stale);
  expect(await join(unrelated)).toEqual(unrelated);

  const second = await connect(account.token);
  const [, joined] = await Promise.all([waitFor(guest, 'room:presence'), send(second, 'room:join', ids)]);
  expect(joined.ok).toBe(true);
  const [update, ack] = await Promise.all([
    waitFor<{ participant: LiveParticipant }>(guest, 'participant:updated'),
    send(tab, 'participant:status', { ...ids, ...stale }),
  ]);
  expect(ack.ok).toBe(true);
  expect(presence(update.participant)).toEqual(stale);
  expect(presence(await disconnect(second, guest, account.user.id))).toEqual(stale);
  expect(await join()).toEqual(stale);
});

test('a live tab from the previous session supplies no presence to a new session', async () => {
  const { account, host, ids } = await setup(false);
  expect(await send(host, 'participant:status', { ...ids, ...stale })).toMatchObject({ ok: true });
  // Keep the old socket connected while the next session opens.
  await db.query('UPDATE room_sessions SET ended_at=clock_timestamp() WHERE id=$1', [ids.sessionId]);
  const tab = await connect(account.token);
  const ack = await send(tab, 'room:join', { roomId: ids.roomId });
  expect(ack.ok).toBe(true);
  expect(ack.data.sessionId).not.toBe(ids.sessionId);
  expect(presence(member(ack.data, account.user.id))).toEqual({ status: 'reading', studyPresence: undefined });
});
