import { spawnSync } from 'node:child_process';
import '../../helpers/boot.ts';
import { expect, test } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { databaseUrl } from '../../helpers/env.ts';
import { drain } from '../../helpers/events.ts';
import { session, type Account } from '../../helpers/timers.ts';

let hour = 0;
// One session of its own day; goals are true for ticked, false for not.
async function study(who: Account, goals: boolean[], options: { status?: string; to?: string; timer?: boolean } = {}) {
  const start = new Date(Date.parse('2025-03-01T10:00:00Z') + 86_400_000 * hour++).toISOString();
  const to = options.to && new Date(Date.parse(start) + 60_000).toISOString();
  const made = await session([{ who, to }], start, undefined,
    { status: options.status, type: options.timer === false ? 'short_break' : 'focus' });
  for (const [i, done] of goals.entries())
    await db.query('INSERT INTO session_goals(session_id,user_id,position,body,is_done) VALUES($1,$2,$3,$4,$5)',
      [made.sessionId, who.user.id, i + 1, 'goal', done]);
  await drain();
}
const earned = async (who: Account) => (await api.get('/api/users/achievements').set(who.auth).expect(200)).body;
const has = async (who: Account) =>
  (await earned(who)).achievements.some((a: { code: string }) => a.code === 'goal_sessions_10');
const rebuild = () => spawnSync('npm', ['run', 'progress:rebuild'], { cwd: new URL('../../../', import.meta.url),
  env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: 'utf8', timeout: 60_000 });

test('ten sessions with a ticked goal and a completed timer, and nothing else counts', async () => {
  const who = await register();
  for (let i = 0; i < 8; i++) await study(who, [true]);
  await study(who, [true, true]); // the ninth: two goals, one session
  await study(who, [true], { timer: false });
  await study(who, [true], { status: 'cancelled' });
  await study(who, [true], { to: 'a minute' });
  await study(who, []);
  await study(who, [false]);
  expect(await has(who)).toBe(false);
  expect((await earned(who)).open).toContainEqual({ code: 'goal_sessions_10', name: 'Goal Getter',
    description: 'Reached a goal and completed a focus timer in 10 sessions', rarity: 'rare' });
  expect(rebuild().status).toBe(0);
  expect(await has(who)).toBe(false);

  await study(who, [true]);
  expect(await has(who)).toBe(true);
  expect((await db.query("SELECT payload->>'code' AS code FROM domain_events WHERE type='achievement.unlocked' AND user_id=$1",
    [who.user.id])).rows.filter(r => r.code === 'goal_sessions_10')).toHaveLength(1);

  await db.query('DELETE FROM user_achievements WHERE user_id=$1', [who.user.id]);
  expect(rebuild().status).toBe(0);
  expect(await has(who)).toBe(true);
}, 120_000);
