import { expect, test } from 'vitest';
import { createRoom, db, register } from '../../helpers/fixtures.ts';
import { createSessionRepository } from '../../../src/modules/sessions/repositories/repository.ts';

type Stay = [person: number, from: string, to: string, kind?: 'open' | 'unseen'];
// Monday 2 March 2026; New York changes its clocks on Sunday 8 March.
const at = (time: string) => (time.includes('T') ? time : '2026-03-03T' + time) + 'Z';

async function weeks(stays: Stay[], options: { zone?: string; since?: Record<number, string>; guests?: number[] } = {}) {
  const host = await register();
  const room = await createRoom(host);
  const session = room.activeSessionId;
  await db.query('DELETE FROM session_participants WHERE session_id=$1', [session]);
  const people = [host, await register(), await register()];
  for (const [person, from, to, kind] of stays)
    await db.query(
      `INSERT INTO session_participants(session_id,user_id,joined_at,last_seen_at,left_at,participation_role,room_id,seat_number)
       VALUES($1,$2,$3,$4,$5,'viewer',$6,(SELECT count(*)+1 FROM session_participants WHERE room_id=$6 AND left_at IS NULL))`,
      [session, people[person].user.id, at(from), at(kind === 'unseen' ? from : to), kind === 'open' ? null : at(to), room.id]);
  const members = people.flatMap(({ user }, i) => options.guests?.includes(i)
    ? [] : [{ userId: user.id as string, since: new Date(at(options.since?.[i] ?? '2026-01-01T00:00:00')) }]);
  return createSessionRepository(db).togetherWeeks(session, members, options.zone ?? 'UTC', 10);
}
const hit = ['2026-03-02'];

test('10 minutes count and 9 minutes 59 seconds do not', async () => {
  expect(await weeks([[0, '10:00:00', '10:09:59'], [1, '10:00:00', '10:09:59']])).toEqual([]);
  expect(await weeks([[0, '10:00:00', '10:10:00'], [1, '10:00:00', '10:10:00']])).toEqual(hit);
});

test('two pieces of 5 minutes count', async () => {
  expect(await weeks([[0, '10:00:00', '11:00:00'], [1, '10:00:00', '10:05:00'], [1, '10:30:00', '10:35:00']])).toEqual(hit);
});

test('never the same two for 10 minutes, but always two there', async () => {
  expect(await weeks([[0, '10:00:00', '10:06:00'], [1, '10:00:00', '10:12:00'], [2, '10:06:00', '10:12:00']])).toEqual(hit);
});

test('a guest and a stay that was never seen do not count', async () => {
  const both: Stay[] = [[0, '10:00:00', '10:30:00'], [1, '10:00:00', '10:30:00']];
  expect(await weeks(both, { guests: [1] })).toEqual([]);
  expect(await weeks([both[0], [1, '10:00:00', '10:30:00', 'unseen']])).toEqual([]);
});

test('a member counts from when they joined the group', async () => {
  const both: Stay[] = [[0, '10:00:00', '10:20:00'], [1, '10:00:00', '10:20:00']];
  expect(await weeks(both, { since: { 1: '10:15:00' } })).toEqual([]);
  expect(await weeks(both, { since: { 1: '10:10:00' } })).toEqual(hit);
});

test('two stays of one person at once count once', async () => {
  const twice: Stay[] = [[0, '10:00:00', '10:06:00'], [0, '10:00:00', '10:06:00']];
  expect(await weeks(twice)).toEqual([]);
  expect(await weeks([...twice, [1, '10:00:00', '10:06:00']])).toEqual([]);
});

test('an open stay counts up to when it was last seen', async () => {
  expect(await weeks([[0, '10:00:00', '10:09:00', 'open'], [1, '10:00:00', '11:00:00']])).toEqual([]);
  expect(await weeks([[0, '10:00:00', '10:10:00', 'open'], [1, '10:00:00', '11:00:00']])).toEqual(hit);
});

// Monday 9 March 00:00 is 17:00Z on Sunday in Ho Chi Minh City and 04:00Z on Monday in New York (05:00Z a week before).
test.each<[string, string, string, string[]]>([
  ['Asia/Ho_Chi_Minh', '2026-03-08T16:55:00', '2026-03-08T17:05:00', []],
  ['Asia/Ho_Chi_Minh', '2026-03-08T16:50:00', '2026-03-08T17:05:00', ['2026-03-02']],
  ['Asia/Ho_Chi_Minh', '2026-03-08T16:50:00', '2026-03-08T17:10:00', ['2026-03-02', '2026-03-09']],
  ['America/New_York', '2026-03-09T03:55:00', '2026-03-09T04:05:00', []],
  ['America/New_York', '2026-03-09T03:50:00', '2026-03-09T04:05:00', ['2026-03-02']],
  ['America/New_York', '2026-03-09T03:50:00', '2026-03-09T04:10:00', ['2026-03-02', '2026-03-09']],
  ['America/New_York', '2026-03-09T04:00:00', '2026-03-09T04:10:00', ['2026-03-09']],
  ['America/New_York', '2026-03-02T04:50:00', '2026-03-02T05:00:00', ['2026-02-23']],
])('%s from %s to %s', async (zone, from, to, expected) => {
  expect(await weeks([[0, from, to], [1, from, to]], { zone })).toEqual(expected);
});
