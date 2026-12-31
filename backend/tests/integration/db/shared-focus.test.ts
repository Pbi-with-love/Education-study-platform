import { expect, test } from 'vitest';
import { createRoom, db, register } from '../../helpers/fixtures.ts';
import { createSessionRepository } from '../../../src/modules/sessions/repositories/repository.ts';

// [person, joined, left or null for an open stay]
type Stay = [number, string, string | null];
const at = (time: string) => '2026-03-03T' + time + 'Z';

async function shared(stays: Stay[], options: {
  people?: number; guests?: number[]; since?: Record<number, string>; segments?: [string, string][];
  status?: string; type?: string; unseen?: number[];
} = {}) {
  const host = await register();
  const room = await createRoom(host);
  const session = room.activeSessionId;
  await db.query('DELETE FROM session_participants WHERE session_id=$1', [session]);
  const people = [host];
  while (people.length < (options.people ?? 3)) people.push(await register());
  for (const [person, from, to] of stays)
    await db.query(
      `INSERT INTO session_participants(session_id,user_id,joined_at,last_seen_at,left_at,participation_role,room_id,seat_number)
       VALUES($1,$2,$3,$4,$5,'viewer',$6,(SELECT count(*)+1 FROM session_participants WHERE room_id=$6 AND left_at IS NULL))`,
      [session, people[person].user.id, at(from),
        at(options.unseen?.includes(person) ? from : to ?? from.replace(/\d\d$/, '30')), to && at(to), room.id]);
  const segments = options.segments ?? [['10:00:00', '10:25:00']];
  const id = (await db.query(
    `INSERT INTO pomodoro_cycles(room_id,session_id,cycle_type,duration_minutes,started_at,ended_at,sync_status)
     VALUES($1,$2,$3,25,$4,$5,$6) RETURNING id`,
    [room.id, session, options.type ?? 'focus', at(segments[0][0]), at(segments.at(-1)![1]),
      options.status ?? 'completed'])).rows[0].id;
  for (const [from, to] of segments)
    await db.query('INSERT INTO pomodoro_segments(cycle_id,started_at,ended_at) VALUES($1,$2,$3)', [id, at(from), at(to)]);
  const members = people.flatMap(({ user }, i) => options.guests?.includes(i)
    ? [] : [{ userId: user.id as string, since: new Date(at(options.since?.[i] ?? '00:00:00')) }]);
  return createSessionRepository(db).sharedFocus(id, members);
}
const whole = (person: number): Stay => [person, '09:00:00', '11:00:00'];

test('two people give the whole cycle, and ten give the same', async () => {
  expect(await shared([whole(0), whole(1)])).toBe(25 * 60);
  expect(await shared(Array.from({ length: 10 }, (_, i) => whole(i)), { people: 10 })).toBe(25 * 60);
});

test('one alone, one and a guest, and nobody give 0', async () => {
  expect(await shared([whole(0)])).toBe(0);
  expect(await shared([whole(0), whole(1)], { guests: [1] })).toBe(0);
  expect(await shared([])).toBe(0);
});

test('a pause gives nothing', async () => {
  expect(await shared([whole(0), whole(1)],
    { segments: [['10:00:00', '10:10:00'], ['10:20:00', '10:35:00']] })).toBe(25 * 60);
});

test('two who overlap for a part', async () => {
  expect(await shared([[0, '10:00:00', '10:15:00'], [1, '10:05:00', '11:00:00']])).toBe(10 * 60);
});

test('someone who joined the group in mid-cycle counts from then on', async () => {
  expect(await shared([whole(0), whole(1)], { since: { 1: '10:20:00' } })).toBe(5 * 60);
});

test('an open stay counts to the end of the cycle', async () => {
  expect(await shared([[0, '10:00:00', null], whole(1)])).toBe(25 * 60);
});

test('a stay that was never seen does not count', async () => {
  expect(await shared([whole(0), whole(1)], { unseen: [1] })).toBe(0);
});

test('two stays of one person count once', async () => {
  expect(await shared([[0, '10:00:00', '10:10:00'], [0, '10:05:00', '10:15:00']])).toBe(0);
  expect(await shared([[0, '10:00:00', '10:10:00'], [0, '10:05:00', '10:15:00'], whole(1)])).toBe(15 * 60);
});

test('a cancelled cycle and a break give nothing', async () => {
  expect(await shared([whole(0), whole(1)], { status: 'cancelled' })).toBe(0);
  expect(await shared([whole(0), whole(1)], { type: 'short_break' })).toBe(0);
});
