import { expect, test } from 'vitest';
import { api, db, error, iso, register } from '../../helpers/fixtures.ts';
import { addMember, createGroup, gurl, type Account } from '../../helpers/groups.ts';

const HOUR = 60, DAY = 24 * HOUR; // in minutes
type Team = Awaited<ReturnType<typeof team>>;
async function team(name = 'Graph club') {
  const owner = await register(), group = await createGroup(owner, name);
  return { owner, id: group.id as string };
}
const link = (t: Team, who = t.owner) => api.post(gurl(t.id, '/challenge/link')).set(who.auth);
const code = async (t: Team): Promise<string> => (await link(t).expect(201)).body.link.code;
const withdraw = (t: Team, who = t.owner) => api.delete(gurl(t.id, '/challenge/link')).set(who.auth);
const preview = (t: Team, value: string, who = t.owner) =>
  api.get(gurl(t.id, '/challenge/preview')).query({ code: value }).set(who.auth);
const accept = (t: Team, value: unknown, who = t.owner) =>
  api.post(gurl(t.id, '/challenge/accept')).set(who.auth).send({ code: value });
const stop = (t: Team, who = t.owner) => api.post(gurl(t.id, '/challenge/stop')).set(who.auth);
const read = async (t: Team, who: Account = t.owner) =>
  (await api.get(gurl(t.id, '/challenge')).set(who.auth).expect(200)).body;
const view = async (t: Team) => (await read(t)).challenge;
const invalid = error('This challenge code is not valid.', 'CHALLENGE_INVALID');
const busy = error('Your group is already in a challenge.', 'CHALLENGE_RUNNING');
const over = error('No challenge is running.', 'INVALID_STATE');
const notOwner = error('Only the owner can do this.', 'NOT_OWNER');
const missing = error('Group not found.', 'GROUP_NOT_FOUND');
const count = async (t: Team) => (await db.query(
  'SELECT count(*)::int AS n FROM group_challenges WHERE challenger_group_id=$1 OR opponent_group_id=$1', [t.id])).rows[0].n;

async function pair() {
  const a = await team('Alpha'), b = await team('Beta');
  await accept(b, await code(a)).expect(201);
  return [a, b] as const;
}
/** Moves the running challenge of a group into the past. */
const pass = (t: Team, minutes: number) => db.query(`UPDATE group_challenges SET
  starts_at=starts_at-$2*interval '1 minute', ends_at=ends_at-$2*interval '1 minute',
  stopped_at=stopped_at-$2*interval '1 minute'
  WHERE challenger_group_id=$1 OR opponent_group_id=$1`, [t.id, minutes]);
/** A focus of `minutes` that ended `after` minutes after the start of the challenge. */
const focus = (t: Team, after: number, minutes: number) => db.query(
  `INSERT INTO group_focus(cycle_id,group_id,started_at,ended_at,seconds)
   SELECT gen_random_uuid(),$1,t-$3*interval '1 minute',t,$3*60 FROM (
     SELECT starts_at+$2*interval '1 minute' AS t FROM group_challenges
     WHERE challenger_group_id=$1 OR opponent_group_id=$1 ORDER BY starts_at DESC LIMIT 1) x`, [t.id, after, minutes]);

test('the whole way for two groups', async () => {
  const a = await team('Alpha'), b = await team('Beta');
  await db.query("UPDATE study_groups SET time_zone='Asia/Ho_Chi_Minh' WHERE id=$1", [a.id]);
  await db.query("UPDATE study_groups SET time_zone='America/New_York' WHERE id=$1", [b.id]);
  const member = await addMember(a.id, a.owner);
  expect(await read(a)).toEqual({ ok: true, challenge: null, link: null });
  const made = (await link(a).expect(201)).body.link;
  expect(made).toEqual({ code: expect.any(String), expiresAt: iso });
  expect(Date.parse(made.expiresAt) - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
  expect((await read(a)).link).toEqual(made);
  expect((await read(a, member)).link).toBeNull();
  expect((await preview(b, made.code).expect(200)).body).toEqual({ ok: true, from: { name: 'Alpha', icon: 'book', color: 'blue' } });
  // Looking stores nothing.
  expect(await count(b)).toBe(0);
  const own = await code(b);
  const accepted = (await accept(b, made.code).expect(201)).body.challenge;
  expect(accepted).toEqual({ startsAt: iso, endsAt: iso, state: 'running', asOf: accepted.startsAt, us: { minutes: 0 },
    them: { name: 'Alpha', icon: 'book', color: 'blue', minutes: 0 }, ourMinutesNow: 0, outcome: null });
  expect(Date.parse(accepted.endsAt) - Date.parse(accepted.startsAt)).toBe(7 * 86_400_000);
  const forA = await view(a);
  expect(forA).toEqual({ ...accepted, them: { ...accepted.them, name: 'Beta' } });
  expect(await view(b)).toEqual(accepted);
  // The code is used up, and the accepting group's own code is withdrawn.
  expect((await read(a)).link).toBeNull();
  expect((await read(b)).link).toBeNull();
  const c = await team();
  await accept(c, made.code).expect(403, invalid);
  await accept(c, own).expect(403, invalid);
  await api.get(gurl(a.id, '/challenge')).set(c.owner.auth).expect(404, missing);
});

test.each<[number, number, string, string]>([[60, 30, 'won', 'lost'], [30, 60, 'lost', 'won'], [45, 45, 'tie', 'tie'],
  [0, 0, 'tie', 'tie']])('%i against %i', async (ours, theirs, mine, other) => {
  const [a, b] = await pair();
  await pass(a, 7 * DAY + 2);
  if (ours) await focus(a, DAY, ours);
  if (theirs) await focus(b, 2 * DAY, theirs);
  expect(await view(a)).toMatchObject({ state: 'ended', outcome: mine, ourMinutesNow: null,
    us: { minutes: ours }, them: { minutes: theirs } });
  expect(await view(b)).toMatchObject({ state: 'ended', outcome: other, us: { minutes: theirs }, them: { minutes: ours } });
});

test('totals move once a day, our own counts at once, and a day holds 240 minutes', async () => {
  const [a, b] = await pair();
  await pass(a, DAY - HOUR);
  await focus(a, 4 * HOUR, 180);
  await focus(a, 8 * HOUR, 180);
  await focus(b, 3 * HOUR, 50);
  expect(await view(a)).toMatchObject({ ourMinutesNow: 240, us: { minutes: 0 }, them: { minutes: 0 } });
  await pass(a, HOUR + 2);
  const shown = await view(a);
  expect(shown).toMatchObject({ ourMinutesNow: 240, us: { minutes: 240 }, them: { minutes: 50 }, outcome: null });
  expect(Date.parse(shown.asOf) - Date.parse(shown.startsAt)).toBe(86_400_000);
});

test('every bad code gives one identical body', async () => {
  const a = await team(), b = await team();
  const replaced = await code(a);
  const expired = await code(a);
  await db.query("UPDATE study_groups SET challenge_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [a.id]);
  expect((await read(a)).link).toBeNull();
  const bad = [replaced, expired, 'unknown'];
  const check = async () => {
    for (const value of bad) {
      await preview(b, value).expect(403, invalid);
      await accept(b, value).expect(403, invalid);
    }
  };
  await check();
  bad.push(await code(a));
  await withdraw(a).expect(200, { ok: true });
  await withdraw(a).expect(200, { ok: true });
  await check();
  const used = await code(a);
  const c = await team();
  await accept(c, used).expect(201);
  bad.push(used);
  await check();
  expect(await count(b)).toBe(0);
});

test('own code, missing code and roles', async () => {
  const a = await team(), b = await team();
  const value = await code(a);
  const target = error('You cannot do this to the owner, another moderator or yourself.', 'INVALID_TARGET');
  await preview(a, value).expect(403, target);
  await accept(a, value).expect(403, target);
  for (const body of [undefined, '', 1]) await accept(b, body).expect(400);
  await api.get(gurl(b.id, '/challenge/preview')).set(b.owner.auth).expect(400);
  const mod = await addMember(b.id, b.owner, 'moderator'), member = await addMember(b.id, b.owner);
  const stranger = await register();
  for (const who of [mod, member, stranger]) {
    const expected: [number, object] = who === stranger ? [404, missing] : [403, notOwner];
    await link(b, who).expect(...expected);
    await withdraw(b, who).expect(...expected);
    await preview(b, value, who).expect(...expected);
    await accept(b, value, who).expect(...expected);
    await stop(b, who).expect(...expected);
  }
  await accept(b, value).expect(201);
  for (const who of [mod, member]) expect((await read(b, who)).link).toBeNull();
});

test('one at a time, for each command', async () => {
  const [a, b] = await pair();
  const c = await team(), value = await code(c);
  for (const t of [a, b]) {
    await link(t).expect(409, busy);
    await preview(t, value).expect(409, busy);
    await accept(t, value).expect(409, busy);
    await withdraw(t).expect(200);
  }
  // Still running in the minute after the end.
  await pass(a, 7 * DAY);
  await link(a).expect(409, busy);
  await stop(a).expect(409, over);
  await pass(a, 2);
  await accept(a, value).expect(201);
  expect((await view(a)).them.name).toBe('Graph club');
});

/** Holds a group row, waits until `waiting` statements queue behind it, then lets them go. */
async function behind(ids: string[], waiting: number, start: () => PromiseLike<{ status: number; body: unknown }>[]) {
  const holder = await db.connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT 1 FROM study_groups WHERE id=ANY($1) FOR UPDATE', [ids]);
    const pending = start().map(request => Promise.resolve(request));
    for (;;) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%study_groups%'`);
      if (rows[0].n >= waiting) break;
      await new Promise(resolve => setImmediate(resolve));
    }
    await holder.query('COMMIT');
    return (await Promise.all(pending)).sort((x, y) => x.status - y.status);
  } finally {
    holder.release();
  }
}

test('two groups accepting one code at once give one challenge', async () => {
  const a = await team(), b = await team(), c = await team(), value = await code(a);
  const [first, second] = await behind([a.id], 2, () => [accept(b, value), accept(c, value)]);
  expect([first.status, second.status]).toEqual([201, 403]);
  expect(second.body).toEqual(invalid);
  expect(await count(a)).toBe(1);
});

test('one group accepting two codes at once gives one challenge', async () => {
  const a = await team(), b = await team(), c = await team();
  const fromB = await code(b), fromC = await code(c);
  const [first, second] = await behind([a.id], 2, () => [accept(a, fromB), accept(a, fromC)]);
  expect([first.status, second.status]).toEqual([201, 409]);
  expect(second.body).toEqual(busy);
  expect(await count(a)).toBe(1);
});

test('either side stops it, only before the end, and only once', async () => {
  for (const side of [0, 1]) {
    const teams = await pair();
    await focus(teams[0], 1, 10);
    const stopped = (await stop(teams[side]).expect(200)).body.challenge;
    expect(stopped).toMatchObject({ state: 'stopped', outcome: null, ourMinutesNow: null,
      us: { minutes: 0 }, them: { minutes: 0 } });
    expect(await view(teams[1 - side])).toMatchObject({ state: 'stopped', outcome: null });
    await stop(teams[0]).expect(409, over);
    await stop(teams[1]).expect(409, over);
  }
  const [a] = await pair();
  await pass(a, 7 * DAY + 2);
  await stop(a).expect(409, over);
  await stop(await team()).expect(409, over);
});

test('it is shown until 7 days after it was over, then a new one can follow', async () => {
  const [a, b] = await pair();
  await pass(a, 14 * DAY - HOUR);
  expect(await view(a)).toMatchObject({ state: 'ended' });
  await pass(a, HOUR + 1);
  expect(await view(a)).toBeNull();
  expect(await view(b)).toBeNull();
  await accept(b, await code(a)).expect(201);
  expect(await view(a)).toMatchObject({ state: 'running' });
  await stop(a).expect(200);
  await pass(a, 7 * DAY + 1);
  expect(await view(a)).toBeNull();
  await code(a);
});

test('a group that is deleted takes its challenges with it', async () => {
  const [a, b] = await pair();
  await api.post(gurl(a.id, '/leave')).set(a.owner.auth).expect(200);
  expect(await view(b)).toBeNull();
  const [c, d] = await pair();
  await api.delete('/api/users/me').set(c.owner.auth).send({ password: 'password' }).expect(200);
  expect(await view(d)).toBeNull();
  expect(await count(d)).toBe(0);
  await code(d);
});

test('handing the group over passes on the goal, the code and the right to stop', async () => {
  const a = await team(), next = await addMember(a.id, a.owner);
  await api.put(gurl(a.id, '/weekly-goal')).set(a.owner.auth).send({ minutes: 60 }).expect(200);
  const made = (await link(a).expect(201)).body.link;
  await api.put(gurl(a.id, '/owner')).set(a.owner.auth).send({ userId: next.user.id }).expect(200);
  expect((await read(a, next)).link).toEqual(made);
  expect((await api.get(gurl(a.id, '/week')).set(next.auth).expect(200)).body.week.goalMinutes).toBe(60);
  const b = await team();
  await accept(b, made.code).expect(201);
  await stop(a, a.owner).expect(403, notOwner);
  await stop(a, next).expect(200);
});

test('a challenge gives no XP, achievement or notification', async () => {
  const total = async () => (await db.query(`SELECT (SELECT count(*) FROM user_achievements)::int AS a,
    (SELECT count(*) FROM activity_feed)::int AS f, (SELECT count(*) FROM domain_events)::int AS e`)).rows[0];
  const a = await team(), b = await team();
  const before = await total();
  await api.put(gurl(a.id, '/weekly-goal')).set(a.owner.auth).send({ minutes: 30 }).expect(200);
  await accept(b, await code(a)).expect(201);
  await stop(b).expect(200);
  expect(await total()).toEqual(before);
});
