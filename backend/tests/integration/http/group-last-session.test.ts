import { expect, test } from 'vitest';
import { api, db, error, iso, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';
import { addMember, createGroup, gurl, type Account } from '../../helpers/groups.ts';

const url = (id: string) => gurl(id, '/last-session');
const last = async (id: string, who: Account) => (await api.get(url(id)).set(who.auth).expect(200)).body.lastSession;
const summary = async (id: string, who: Account) =>
  (await api.get('/api/sessions/' + id + '/summary').set(who.auth).expect(200)).body.summary;
async function fixture() {
  const owner = await register(), group = await createGroup(owner);
  const open = async () => (await api.post(gurl(group.id, '/room')).set(owner.auth)).body.room.id as string;
  const roomId = await open();
  async function enter(who: Account, inviteCode?: string) {
    await api.post('/api/rooms/' + roomId + '/join').set(who.auth).send({ inviteCode }).expect(200);
    const socket = await connect(who.token);
    const ask = (event: string, data = {}) => socket.timeout(2500).emitWithAck(event, { roomId, ...data });
    const ack = await ask('room:join');
    expect(ack).toMatchObject({ ok: true });
    return { ask, sessionId: ack.data.sessionId as string };
  }
  return { owner, group, roomId, open, enter };
}
/** Gives every stay of the session this many seconds, ending now; arrivals follow `order`. */
async function measured(sessionId: string, seconds: number, order: Account[] = []) {
  await db.query(`UPDATE session_participants SET joined_at=clock_timestamp()-$2*interval '1 second'
      +coalesce(array_position($3::uuid[],user_id),0)*interval '1 millisecond',
    last_seen_at=clock_timestamp() WHERE session_id=$1`,
  [sessionId, seconds, order.map(who => who.user.id)]);
  await db.query('UPDATE session_participants SET left_at=last_seen_at WHERE session_id=$1 AND left_at IS NOT NULL', [sessionId]);
}

test('what was measured, the same as the summary, with guests and former members only counted', async () => {
  const { owner, group, roomId, enter } = await fixture();
  const member = await addMember(group.id, owner), former = await addMember(group.id, owner);
  const absent = await addMember(group.id, owner), guest = await register();
  const host = await enter(owner), sessionId = host.sessionId;
  const second = await enter(member), third = await enter(former);
  const { invite } = (await api.post('/api/rooms/' + roomId + '/invites').set(owner.auth).expect(201)).body;
  const fourth = await enter(guest, invite.code);
  await host.ask('goal:set', { sessionId, goals: [{ text: 'secret goal' }, { text: 'other' }] });
  const goal = (await db.query("SELECT id FROM session_goals WHERE session_id=$1 AND body='secret goal'", [sessionId])).rows[0].id;
  await host.ask('goal:toggle', { sessionId, goalId: goal, done: true });
  await second.ask('question:ask', { sessionId, body: 'secret question', isAnonymous: false });
  for (const who of [third, fourth, second, host]) await who.ask('room:leave', { sessionId });
  await measured(sessionId, 600, [member, owner, former, guest]);
  await api.post(gurl(group.id, '/leave')).set(former.auth).expect(200);
  const count = async () => (await db.query('SELECT count(*) FROM domain_events')).rows[0].count;
  const events = await count();
  const res = await api.get(url(group.id)).set(absent.auth).expect(200);
  expect(res.text).not.toContain('secret');
  expect(await count()).toBe(events);
  const seen = await summary(sessionId, owner);
  expect(res.body).toEqual({ ok: true, lastSession: {
    sessionId, startedAt: seen.startedAt, endedAt: iso, goalsDone: 1, goalsTotal: 2, questions: seen.questions,
    participants: [member, owner].map(who => seen.participants.find((p: { userId: string }) => p.userId === who.user.id)),
    guestCount: 2,
  } });
  expect(res.body.lastSession).toMatchObject({ endedAt: seen.endedAt, goalsDone: seen.room.goalsDone, questions: { total: 1, answered: 0 } });
});

test('the newest ended session with a minute of study, also of a closed room', async () => {
  const { owner, group, roomId, open, enter } = await fixture();
  expect(await last(group.id, owner)).toBeNull();
  const session = async (seconds: number) => {
    const me = await enter(owner);
    await me.ask('room:leave', { sessionId: me.sessionId });
    await measured(me.sessionId, seconds);
    return me.sessionId;
  };
  await session(10);
  expect(await last(group.id, owner)).toBeNull();
  const first = await session(300);
  expect(await last(group.id, owner)).toMatchObject({ sessionId: first });
  await session(20);
  await enter(owner);
  expect(await last(group.id, owner)).toMatchObject({ sessionId: first });
  await api.post('/api/rooms/' + roomId + '/close').set(owner.auth).expect(200);
  // Closing ended the live session, which has no minute yet.
  expect(await open()).not.toBe(roomId);
  expect(await last(group.id, owner)).toMatchObject({ sessionId: first });
});

test('a stranger finds no group', async () => {
  const { group } = await fixture(), stranger = await register();
  await api.get(url(group.id)).set(stranger.auth).expect(404, error('Group not found.', 'GROUP_NOT_FOUND'));
});
