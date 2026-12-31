import { expect, test, vi } from 'vitest';
import { clientEventSchemas, type ClientToServerEvents } from '@nexus/contracts';
import { setup, connect, waitFor } from '../../helpers/socket.ts';
import { createRoom, db, message, register, vacate } from '../../helpers/fixtures.ts';

type Event = keyof typeof clientEventSchemas;
async function counts() {
  return (
    await db.query(`SELECT (SELECT count(*) FROM room_messages) messages,
    (SELECT count(*) FROM message_reactions) reactions,
    (SELECT count(*) FROM pomodoro_cycles) cycles`)
  ).rows[0];
}

test('every command enforces payload, room and role before effects', async () => {
  const { member, host, guest, ids } = await setup(false);
  const outsider = await register();
  const other = await createRoom(outsider);
  const socket = await connect(outsider.token);
  const room = { roomId: ids.roomId };
  const reaction = {
    ...room,
    messageId: await message(ids.roomId, ids.sessionId),
    reaction: '🔥',
  } as const;
  const rows = {
    'room:join': [ids, 'viewer'],
    'goal:set': [{ ...room, goals: [{ text: 'a' }] }, 'member'],
    'goal:toggle': [{ ...room, goalId: crypto.randomUUID() as string, done: true }, 'member'],
    'room:close': [room, 'host'],
    'room:preview:set': [{ ...room, requestId: crypto.randomUUID(), enabled: false }, 'host'],
    'room:phase:set': [{ ...room, phase: 'SOLUTION' }, 'controller'],
    'pomodoro:start': [ids, 'controller'],
    'pomodoro:pause': [room, 'controller'],
    'pomodoro:resume': [room, 'controller'],
    'pomodoro:cancel': [room, 'controller'],
    'participant:status': [{ ...room, status: 'coding' }, 'member'],
    'question:ask': [{ ...room, body: 'q', isAnonymous: true }, 'member'],
    'question:vote': [{ ...room, questionId: crypto.randomUUID() as string, vote: true }, 'member'],
    'chat:send': [{ ...ids, body: 'hi', questionId: crypto.randomUUID() as string }, 'member'],
    'question:accept': [{ ...room, questionId: crypto.randomUUID() as string, messageId: crypto.randomUUID() as string }, 'member'],
    'message:delete': [{ ...room, messageId: crypto.randomUUID() as string }, 'member'],
    'question:delete': [{ ...room, questionId: crypto.randomUUID() as string }, 'member'],
    'reaction:send': [reaction, 'member'],
    'reaction:remove': [reaction, 'member'],
    'media:source': [{
      ...room, requestId: crypto.randomUUID(), grantId: crypto.randomUUID(), mediaEpoch: 1, source: 'camera', enabled: true,
    }, 'viewer'],
    'room:leave': [room, 'viewer'],
    'media:join': [{ ...room, requestId: crypto.randomUUID() }, 'viewer'],
    'media:leave': [{ ...room, requestId: crypto.randomUUID(), grantId: crypto.randomUUID(), mediaEpoch: 1 }, 'viewer'],
  } satisfies { [K in Event]: [Parameters<ClientToServerEvents[K]>[0], 'controller' | 'host' | 'member' | 'viewer'] };
  const events = Object.keys(rows) as Event[];
  expect(events.slice().sort()).toEqual(Object.keys(clientEventSchemas).sort());
  const received = vi.fn();
  const before = await counts();
  host.onAny(received);
  for (const event of events) {
    const [payload] = rows[event];
    expect(await socket.timeout(2000).emitWithAck(event), event).toMatchObject({
      ok: false, code: 'INVALID_INPUT',
    });
    for (const bad of [undefined, null, 'bad', {}, { ...payload, roomId: 'bad' }]) {
      expect(await socket.timeout(2000).emitWithAck(event, bad), event).toMatchObject({
        ok: false,
        code: 'INVALID_INPUT',
      });
    }
    expect(await socket.timeout(2000).emitWithAck(event, payload), event).toMatchObject({
      ok: false,
      code: event === 'room:join' ? 'NOT_A_MEMBER' : 'NOT_IN_ROOM',
    });
  }
  expect(
    await socket
      .timeout(2000)
      .emitWithAck('room:join', { roomId: other.id, sessionId: other.activeSessionId }),
  ).toMatchObject({ ok: true, data: { roomId: other.id } });
  for (const event of events)
    if (event !== 'room:join') {
      expect(await socket.timeout(2000).emitWithAck(event, rows[event][0]), event).toMatchObject({
        ok: false,
        code: 'NOT_IN_ROOM',
      });
    }
  expect(received).not.toHaveBeenCalled();
  expect(await counts()).toEqual(before);
  await host.timeout(2000).emitWithAck('room:phase:set', { ...room, phase: 'DISCUSSION' });
  await vacate(member); // Watch and a held chair exclude each other (091)
  for (const lurk of [true, false]) {
    const presence = waitFor(host, lurk ? 'room:viewers' : 'room:presence');
    expect(await guest.timeout(2000).emitWithAck('room:join', { ...ids, lurk })).toMatchObject({ ok: true, data: { roomId: ids.roomId } });
    await presence;
    received.mockClear();
    const snapshot = await counts();
    for (const event of events) {
      const [payload, level] = rows[event];
      if (level === 'controller' || level === 'host' || (lurk && level === 'member')) {
        expect(await guest.timeout(2000).emitWithAck(event, payload), event).toMatchObject({
          ok: false,
          code: level === 'host' ? 'NOT_HOST' : level === 'controller' ? 'NOT_CONTROLLER' : 'READ_ONLY',
        });
      }
    }
    expect(received).not.toHaveBeenCalled();
    expect(await counts()).toEqual(snapshot);
    if (!lurk) {
      await host.timeout(2000).emitWithAck('question:ask', { ...room, body: 'host', isAnonymous: false });
      rows['question:vote'][0].questionId = (await db.query('SELECT id FROM questions WHERE room_id=$1',[ids.roomId])).rows[0].id;
      guest.on('question:updated', ({ question }) => {
        if (question.body === 'q') rows['question:delete'][0].questionId = rows['chat:send'][0].questionId = rows['question:accept'][0].questionId = question.id;
      });
      guest.once('chat:new', ({ id }) => { rows['message:delete'][0].messageId = rows['question:accept'][0].messageId = id; });
    }
    guest.once('goal:updated', ({ goals }) => { rows['goal:toggle'][0].goalId = goals[0].id; });
    for (const event of Object.keys(rows) as Event[]) {
      const [payload, level] = rows[event];
      if (event === 'room:join' || level === 'controller' || level === 'host' || (lurk && level === 'member')) continue;
      if (event === 'media:source') {
        expect(await guest.timeout(2000).emitWithAck(event, payload)).toMatchObject({
          ok: false, code: lurk ? 'READ_ONLY' : 'INVALID_STATE',
        });
        continue;
      }
      if (event === 'media:join' || event === 'media:leave') {
        expect((await guest.timeout(2000).emitWithAck(event, payload)).ok).toBe(false);
        continue;
      }
      expect(await guest.timeout(2000).emitWithAck(event, payload), event).toEqual(
        event === 'chat:send' ? { ok: true, data: expect.objectContaining({ body: 'hi', clientMessageId: null }) }
          : event === 'room:leave' ? { ok: true, data: { state: 'released' } } : { ok: true },
      );
    }
  }
});
