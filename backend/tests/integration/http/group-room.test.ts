import { expect, test } from 'vitest';
import { api, createRoom, db, error, register, str } from '../../helpers/fixtures.ts';
import { addMember, createGroup, gurl, type Account } from '../../helpers/groups.ts';

const notFound = error('Group not found.', 'GROUP_NOT_FOUND');
const open = (id: string, who: Account) => api.post(gurl(id, '/room')).set(who.auth);
const show = async (id: string, who: Account) => (await api.get(gurl(id, '/room')).set(who.auth).expect(200)).body.room;
const join = (roomId: string, who: Account, body: object = {}) =>
  api.post('/api/rooms/' + roomId + '/join').set(who.auth).send(body);
const preview = async (roomId: string, who: Account) =>
  (await api.get('/api/rooms/' + roomId + '/preview').set(who.auth).expect(200)).body;
const messages = (roomId: string, who: Account) => api.get('/api/rooms/' + roomId + '/messages').set(who.auth);
const rows = async (sql: string, params: unknown[]) => (await db.query(sql, params)).rows;
async function fixture() {
  const owner = await register(), group = await createGroup(owner, 'Night owls');
  const member = await addMember(group.id, owner);
  return { owner, group, member };
}

test('a member opens one private room of 12, without a session, a member row or an event', async () => {
  const { owner, group, member } = await fixture();
  expect(await show(group.id, member)).toBeNull();
  const profile = async (who: Account) => (await api.get('/api/users/profile').set(who.auth).expect(200)).body;
  const before = [await profile(owner), await profile(member)];
  const { room } = (await open(group.id, member).expect(201)).body;
  expect(room).toMatchObject({ title: 'Night owls', visibility: 'private', roomType: 'focus', difficultyLevel: 'intermediate',
    maxCapacity: 12, status: 'active', hostUserId: owner.user.id, hostName: 'Ada', slug: str, state: 'open', participantCount: 0 });
  expect((await open(group.id, owner).expect(200)).body.room).toMatchObject({ id: room.id });
  expect(await show(group.id, member)).toMatchObject({ id: room.id, state: 'open', participantCount: 0 });
  for (const table of ['room_sessions', 'room_members', 'domain_events'])
    expect(await rows(`SELECT 1 FROM ${table} WHERE room_id=$1`, [room.id])).toEqual([]);
  expect([await profile(owner), await profile(member)]).toEqual(before);
});

test('two calls at once give one room', async () => {
  const { owner, group, member } = await fixture();
  const holder = await db.connect();
  let results;
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT 1 FROM study_groups WHERE id=$1 FOR NO KEY UPDATE', [group.id]);
    const both = Promise.all([owner, member].map(async who => open(group.id, who)));
    for (let i = 0; ; i++) {
      const [{ n }] = await rows(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'", []);
      if (n >= 2) break;
      if (i > 2000) throw Error('Nothing waits for the lock');
      await new Promise(setImmediate);
    }
    await holder.query('COMMIT');
    results = await both;
  } finally {
    await holder.query('ROLLBACK');
    holder.release();
  }
  expect(results.map(res => res.status).sort()).toEqual([200, 201]);
  expect(results[0].body.room.id).toBe(results[1].body.room.id);
  expect(await rows('SELECT 1 FROM study_rooms WHERE group_id=$1', [group.id])).toHaveLength(1);
});

test('a stranger finds no group', async () => {
  const { group } = await fixture(), stranger = await register();
  await open(group.id, stranger).expect(404, notFound);
  await api.get(gurl(group.id, '/room')).set(stranger.auth).expect(404, notFound);
  await open(crypto.randomUUID(), stranger).expect(404, notFound);
  expect(await rows('SELECT 1 FROM study_rooms WHERE group_id=$1', [group.id])).toEqual([]);
});

test('after closing, the next call opens a new one; a new name follows, the slug stays', async () => {
  const { owner, group, member } = await fixture();
  const first = (await open(group.id, member).expect(201)).body.room;
  await api.patch(gurl(group.id)).set(owner.auth).send({ name: 'Early birds' }).expect(200);
  expect(await show(group.id, member)).toMatchObject({ title: 'Early birds', slug: first.slug });
  await api.post('/api/rooms/' + first.id + '/close').set(owner.auth).expect(200);
  expect(await show(group.id, member)).toBeNull();
  const second = (await open(group.id, member).expect(201)).body.room;
  expect(second.id).not.toBe(first.id);
});

test('a member enters without an invite: visibly, silently, preview and messages', async () => {
  const { group, member } = await fixture();
  const { room } = (await open(group.id, member).expect(201)).body;
  const allowed = { allowed: true, code: null };
  expect(await preview(room.id, member)).toMatchObject({ join: allowed, silent: allowed, preview: { title: 'Night owls' } });
  await messages(room.id, member).expect(200);
  await join(room.id, member, { silent: true }).expect(200);
  expect(await rows('SELECT 1 FROM room_members WHERE room_id=$1', [room.id])).toEqual([]);
  await join(room.id, member).expect(200);
  expect(await rows('SELECT role,member_status FROM room_members WHERE room_id=$1', [room.id]))
    .toEqual([{ role: 'member', member_status: 'active' }]);
});

test('a stranger needs an invite; a guest comes in by one and is no group member', async () => {
  const { owner, group, member } = await fixture(), stranger = await register();
  const { room } = (await open(group.id, member).expect(201)).body;
  expect((await join(room.id, stranger).expect(403)).body.code).toBe('INVITE_REQUIRED');
  expect((await join(room.id, stranger, { silent: true }).expect(403)).body.code).toBe('INVITE_REQUIRED');
  expect((await messages(room.id, stranger).expect(403)).body.code).toBe('INVITE_REQUIRED');
  expect(await preview(room.id, stranger)).toMatchObject({ join: { allowed: false, code: 'INVITE_REQUIRED' }, preview: null });
  const { invite } = (await api.post('/api/rooms/' + room.id + '/invites').set(owner.auth).expect(201)).body;
  const allowed = { allowed: true, code: null };
  const invited = await api.get('/api/rooms/' + room.id + '/preview').query({ inviteCode: invite.code }).set(stranger.auth).expect(200);
  expect(invited.body.join).toEqual(allowed);
  await join(room.id, stranger, { inviteCode: invite.code }).expect(200);
  expect((await preview(room.id, stranger)).join).toEqual(allowed);
  const last = await api.get('/api/users/last-session').set(stranger.auth).expect(200);
  expect(last.body.room).toMatchObject({ id: room.id, join: allowed });
  await api.get(gurl(group.id, '/room')).set(stranger.auth).expect(404, notFound);
});

test('a ban and a full room hold for group members too', async () => {
  const { owner, group, member } = await fixture(), other = await addMember(group.id, owner);
  const { room } = (await open(group.id, member).expect(201)).body;
  await join(room.id, member).expect(200);
  await db.query('UPDATE study_rooms SET max_capacity=1 WHERE id=$1', [room.id]);
  expect((await join(room.id, other).expect(409)).body.code).toBe('ROOM_FULL');
  await join(room.id, other, { silent: true }).expect(200);
  await api.patch('/api/rooms/' + room.id + '/members/' + member.user.id).set(owner.auth).send({ action: 'ban' }).expect(200);
  expect((await join(room.id, member).expect(403)).body.code).toBe('BANNED');
  expect((await messages(room.id, member).expect(403)).body.code).toBe('BANNED');
});

test('the group room is in no public list', async () => {
  const { group, member } = await fixture(), stranger = await register();
  await createRoom(stranger);
  const { room } = (await open(group.id, member).expect(201)).body;
  await join(room.id, member).expect(200);
  for (const path of ['/api/rooms', '/api/topics', '/api/topics/trending'])
    expect((await api.get(path).set(stranger.auth).expect(200)).text).not.toContain(room.id);
  expect((await api.get('/api/users/feed').set(stranger.auth).expect(200)).text).not.toContain(room.id);
});
