import { expect, test } from 'vitest';
import { api, createRoom, db, register, createAndVacate, vacate } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';
import { drain } from '../../helpers/events.ts';

async function counts() {
  const tables = await db.query("SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  return (await db.query(tables.rows.map(({ name }) => `SELECT count(*) FROM ${name}`).join(' UNION ALL '))).rows;
}

const allowed = { allowed: true, code: null };
const denied = (code: string) => ({ allowed: false, code });
type Account = Awaited<ReturnType<typeof register>>;
const preview = async (account: Account, key: string, inviteCode?: string) =>
  (await api.get('/api/rooms/' + key + '/preview').set(account.auth).query({ inviteCode }).expect(200)).body;

test('public by slug and id, full, inside, online, last session and privacy', async () => {
  await db.query("UPDATE domain_events SET processed_at=clock_timestamp() WHERE processed_at IS NULL");
  const host = await register(), member = await register(), viewer = await register();
  for (const [user, name] of [[member, 'ParticipantOnly'], [viewer, 'ViewerOnly']] as const)
    await db.query('UPDATE user_profiles SET display_name=$2 WHERE user_id=$1', [user.user.id, name]);
  const room = await createRoom(host, 'Preview Topic', { maxCapacity: 2 });
  const roomId = room.id;
  await api.get('/api/rooms/missing/preview').set(host.auth).expect(404);
  expect(await preview(viewer, room.slug)).toMatchObject({ roomId, join: allowed, silent: allowed });
  await api.post('/api/rooms/' + roomId + '/join').set(member.auth).expect(200);
  const tab = await connect(host.token);
  for (const socket of [tab, await connect(member.token)])
    expect(await socket.timeout(5000).emitWithAck('room:join', { roomId })).toMatchObject({ ok: true });
  const watch = await connect(viewer.token);
  expect(await watch.timeout(5000).emitWithAck('room:join', { roomId, lurk: true })).toMatchObject({ ok: true });
  await tab.timeout(5000).emitWithAck('pomodoro:start', { roomId, cycleType: 'long_break' });
  await drain();
  const stranger = await register(); // no visit at all, so only the full room refuses it
  const before = await counts();
  const result = await preview(viewer, roomId);
  expect(result).toEqual({ ok: true, roomId, join: denied('INVALID_STATE'), silent: allowed, preview: {
    slug: room.slug, title: room.title, topic: room.topic, description: null, difficultyLevel: 'intermediate',
    roomType: 'focus', visibility: 'public', hostName: 'Ada', maxCapacity: 2, participantCount: 2,
    state: 'break', phase: 'PROBLEM', serverTime: expect.any(Number), previewEnabled: true,
    timer: expect.objectContaining({ cycleType: 'long_break', status: 'running' }),
  } });
  expect(JSON.stringify(result)).not.toMatch(/ParticipantOnly|ViewerOnly/);
  expect((await preview(stranger, roomId)).join).toEqual(denied('ROOM_FULL'));
  expect((await preview(member, roomId)).join).toEqual(allowed);
  expect((await api.get('/api/users/last-session').set(member.auth).expect(200)).body.room)
    .toMatchObject({ state: 'break', participantCount: 2, join: allowed });
  expect(await counts()).toEqual(before);
});

test('private chill, valid, expired, foreign, member, host, banned and closed disclose only allowed fields', async () => {
  const host = await register(), guest = await register();
  const attrs = { visibility: 'private', title: 'Secret Title', description: 'Secret Description', roomType: 'chill' };
  const room = await createRoom(host, 'Secret Topic', attrs);
  const roomId = room.id;
  const invite = async (id: string) => (await api.post('/api/rooms/' + id + '/invites').set(host.auth).expect(201)).body.invite;
  const valid = await invite(roomId), expired = await invite(roomId);
  await vacate(host);
  const foreign = await invite((await createAndVacate(host, undefined, attrs)).id);
  await db.query('UPDATE room_invites SET expires_at=clock_timestamp() WHERE id=$1', [expired.id]);
  async function refused(code: string, value?: string) {
    expect(await preview(guest, roomId, value)).toEqual({
      ok: true, roomId, join: denied(code), silent: denied(code), preview: null,
    });
  }
  await refused('INVITE_REQUIRED');
  await refused('INVITE_INVALID', expired.code);
  await refused('INVITE_INVALID', foreign.code);
  const visible = { join: allowed, silent: allowed, preview: { title: room.title, phase: null } };
  expect(await preview(guest, roomId, valid.code)).toMatchObject(visible);
  expect(await preview(host, roomId)).toMatchObject(visible);
  await api.post('/api/rooms/' + roomId + '/join').set(guest.auth).send({ inviteCode: valid.code }).expect(200);
  await vacate(guest); // a held chair excludes Watch (091)
  expect(await preview(guest, roomId)).toMatchObject(visible);
  await db.query("UPDATE room_members SET member_status='banned' WHERE room_id=$1 AND user_id=$2", [roomId, guest.user.id]);
  await refused('BANNED', valid.code);
  await api.post('/api/rooms/' + roomId + '/close').set(host.auth).expect(200);
  await refused('ROOM_CLOSED');
});

test('NUL input is refused at HTTP and socket boundaries', async () => {
  const account = await register();
  const room = await createRoom(account, undefined, { roomType: 'chill' });
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const tab = await connect(account.token);
  const joined = await tab.timeout(5000).emitWithAck('room:join', ids);
  expect(joined.data).toMatchObject({ phase: null, timer: null, serverTime: expect.any(Number) });
  expect.soft((await api.get('/api/rooms?q=%00').set(account.auth)).status).toBe(400);
  expect.soft((await api.get('/api/rooms/%00/preview').set(account.auth)).status).toBe(404);
  expect.soft((await api.post('/api/rooms').set(account.auth).send({ title: 'a\0' })).status).toBe(400);
  for (const event of ['chat:send', 'question:ask'])
    expect.soft(await tab.timeout(5000).emitWithAck(event, { ...ids, body: 'a\0', isAnonymous: false }))
      .toMatchObject({ ok: false, code: 'INVALID_INPUT' });
});
