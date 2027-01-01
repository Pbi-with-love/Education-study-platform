import { expect, test, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import { logs } from '../../helpers/boot.ts';
import { createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, setup } from '../../helpers/socket.ts';

function send(socket: Socket, event: 'room:join' | 'room:leave' | 'participant:status', payload: object) {
  return socket.timeout(3000).emitWithAck(event, payload);
}

async function announceReadingStatus(
  host: Socket, guest: Socket, ids: { roomId: string }, userId: string, studyPresence: object,
) {
  const update = vi.fn();
  guest.on('participant:updated', update);
  try {
    expect(await send(host, 'participant:status', { ...ids, status: 'reading', studyPresence })).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(update).toHaveBeenCalledWith({
      roomId: ids.roomId, participant: expect.objectContaining({ userId, socketId: host.id, status: 'reading', studyPresence }),
    }));
  } finally {
    guest.off('participant:updated', update);
  }
}

test('joins announce study presence and inherit it only from a live tab of the same room and member', async () => {
  const { account, host, guest, ids } = await setup(false);
  const studyPresence = { availability: 'need_help', activity: 'Coding' };
  const joined = vi.fn();
  const snapshot = vi.fn();
  host.on('participant:joined', joined);
  guest.on('room:snapshot', snapshot);
  const entered = await send(guest, 'room:join', { ...ids, status: 'coding', studyPresence });
  const guestTile = { userId: expect.any(String), socketId: guest.id, status: 'stuck', studyPresence };
  expect(entered).toMatchObject({ ok: true, data: { participants: expect.arrayContaining([expect.objectContaining(guestTile)]) } });
  expect(snapshot).toHaveBeenCalledWith(entered.data);
  await vi.waitFor(() => expect(joined).toHaveBeenCalledWith({ roomId: ids.roomId, participant: expect.objectContaining(guestTile) }));
  expect(entered.data.participants.find((p: { socketId: string }) => p.socketId === host.id))
    .not.toHaveProperty('studyPresence');

  const tab = await connect(account.token);
  const initial = { availability: 'focusing', activity: 'Coding' };
  expect(await send(host, 'room:join', { ...ids, studyPresence: initial })).toMatchObject({ ok: true });
  const inherited = await send(tab, 'room:join', { ...ids, status: 'reading' });
  expect(inherited).toMatchObject({ ok: true, data: { participants: expect.arrayContaining([
    expect.objectContaining({ userId: account.user.id, socketId: tab.id, status: 'coding', studyPresence: initial }),
  ]) } });

  expect(await send(host, 'room:leave', ids)).toEqual({ ok: true, data: { state: 'still_seated' } });
  expect(await send(tab, 'room:leave', ids)).toEqual({ ok: true, data: { state: 'released' } });
  const otherRoom = await createRoom(account);
  const isolated = await connect(account.token);
  const other = await send(isolated, 'room:join', { roomId: otherRoom.id });
  expect(other).toMatchObject({ ok: true });
  expect(other.data.participants[0]).not.toHaveProperty('studyPresence');
});

test('status updates replace activity across same-room tabs, then clear it through either input', async () => {
  const { account, host, guest, ids } = await setup();
  const tab = await connect(account.token);
  const update = vi.fn();
  const echo = vi.fn();
  const legacy = vi.fn();
  guest.on('participant:updated', update).on('participant:status', legacy);
  host.on('participant:updated', echo);
  const observer = await register();
  const otherRoom = await createRoom(observer);
  const isolated = await connect(observer.token);
  const otherIds = { roomId: otherRoom.id };
  expect(await send(isolated, 'room:join', otherIds)).toMatchObject({ ok: true });
  const isolatedEvent = vi.fn();
  isolated.on('participant:updated', isolatedEvent).on('participant:status', isolatedEvent);
  expect(await send(tab, 'room:join', ids)).toMatchObject({ ok: true });

  const attendance = async () => (await db.query(
    "SELECT to_jsonb(p) - 'last_seen_at' AS stay FROM session_participants p WHERE session_id=$1 ORDER BY user_id", [ids.sessionId],
  )).rows;
  const before = await attendance();
  const logOffset = logs().length;
  async function change(extra: object, status: string, studyPresence?: object) {
    update.mockClear();
    echo.mockClear();
    legacy.mockClear();
    expect(await send(host, 'participant:status', { ...ids, ...extra })).toMatchObject({ ok: true });
    const tile = { userId: account.user.id, status, socketId: tab.id };
    const expected = { roomId: ids.roomId, participant: expect.objectContaining(
      studyPresence ? { ...tile, studyPresence } : tile,
    ) };
    await vi.waitFor(() => {
      expect(update).toHaveBeenCalledWith(expected);
      expect(echo).toHaveBeenCalledWith(expected);
      expect(legacy).toHaveBeenCalledWith({ roomId: ids.roomId, socketId: host.id, userId: account.user.id, status });
    });
    if (!studyPresence) expect(update.mock.lastCall?.[0].participant).not.toHaveProperty('studyPresence');
  }

  await change({ status: 'reading', studyPresence: { availability: 'available', activity: '  private-activity-062  ' } },
    'reading', { availability: 'available', activity: 'private-activity-062' });
  await change({ status: 'reading', studyPresence: { availability: 'focusing', activity: 'Coding' } },
    'coding', { availability: 'focusing', activity: 'Coding' });
  await change({ status: 'coding', studyPresence: { availability: 'break' } }, 'reading', { availability: 'break' });
  expect(await attendance()).toEqual(before);
  expect(JSON.stringify(logs().slice(logOffset))).not.toContain('private-activity-062');

  const afterLeave = vi.fn();
  guest.on('participant:updated', afterLeave);
  expect(await send(tab, 'room:leave', ids)).toMatchObject({ ok: true });
  await vi.waitFor(() => expect(afterLeave).toHaveBeenCalledWith({
    roomId: ids.roomId,
    participant: expect.objectContaining({ socketId: host.id, studyPresence: { availability: 'break' } }),
  }));
  expect(await send(tab, 'room:join', ids)).toMatchObject({ ok: true });
  await change({ status: 'stuck' }, 'stuck');
  const latest = await send(guest, 'room:join', ids);
  expect(latest.data.participants.find((p: { userId: string }) => p.userId === account.user.id))
    .not.toHaveProperty('studyPresence');
  const other = await send(isolated, 'room:join', otherIds);
  expect(other.data.participants[0]).toMatchObject({ status: 'reading' });
  expect(other.data.participants[0]).not.toHaveProperty('studyPresence');
  expect(isolatedEvent).not.toHaveBeenCalled();
});

test('invalid input emits nothing and leaves the previous presence intact', async () => {
  const { account, host, guest, ids } = await setup();
  const studyPresence = { availability: 'away', activity: 'Reading' };
  await announceReadingStatus(host, guest, ids, account.user.id, studyPresence);
  const seen = vi.fn();
  guest.onAny(seen);
  const invalid = [
    { availability: 'busy' },
    { availability: 'available', activity: '  ' },
    { availability: 'available', activity: '\nCoding' },
    { availability: 'available', activity: '📚'.repeat(41) },
  ];
  const results = [];
  for (const presence of invalid) {
    for (const event of ['room:join', 'participant:status'] as const) {
      results.push(await send(host, event, { ...ids, status: 'stuck', studyPresence: presence }));
    }
  }
  expect(results).toEqual(Array.from({ length: 8 }, () => expect.objectContaining({ ok: false, code: 'INVALID_INPUT' })));
  const latest = await send(guest, 'room:join', ids);
  expect(seen).not.toHaveBeenCalledWith('participant:status', expect.anything());
  expect(seen).not.toHaveBeenCalledWith('participant:updated', expect.anything());
  expect(latest.data.participants).toContainEqual(expect.objectContaining({ userId: account.user.id, status: 'reading', studyPresence }));
});

test('a same-member tab cannot switch to Watch or overwrite seated presence', async () => {
  const { account, host, guest, ids } = await setup();
  const studyPresence = { availability: 'break' };
  await announceReadingStatus(host, guest, ids, account.user.id, studyPresence);
  const tab = await connect(account.token);
  const changed = vi.fn();
  guest.on('participant:updated', changed).on('participant:status', changed);
  const attempt = { ...ids, status: 'stuck', studyPresence: { availability: 'need_help' } };
  const joined = await send(tab, 'room:join', { ...attempt, lurk: true });
  expect(await send(tab, 'participant:status', attempt)).toMatchObject({ ok: false, code: 'NOT_IN_ROOM' });
  expect(changed).not.toHaveBeenCalled();
  expect(joined).toMatchObject({ ok: false, code: 'INVALID_STATE' });
  const retained = await send(host, 'room:join', ids);
  expect(retained.data.participants).toContainEqual(expect.objectContaining({ socketId: host.id, studyPresence }));
});
