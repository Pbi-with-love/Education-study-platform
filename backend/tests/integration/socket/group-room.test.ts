import { expect, test, vi } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';
import { addMember, createGroup, gurl, roster, type Account } from '../../helpers/groups.ts';

type Client = Awaited<ReturnType<typeof connect>>;
const ask = (socket: Client, event: string, data: object) => socket.timeout(6000).emitWithAck(event, data);
const rows = async (sql: string, params: unknown[]) => (await db.query(sql, params)).rows;
const memberRow = async (roomId: string, who: Account) =>
  (await rows('SELECT role,member_status FROM room_members WHERE room_id=$1 AND user_id=$2', [roomId, who.user.id]))[0];
const openStays = (roomId: string, who: Account) => rows(
  `SELECT 1 FROM session_participants p JOIN room_sessions s ON s.id=p.session_id
   WHERE s.room_id=$1 AND p.user_id=$2 AND p.left_at IS NULL`, [roomId, who.user.id]);
const theRoom = async (roomId: string) =>
  (await rows('SELECT title,status,host_user_id,group_id FROM study_rooms WHERE id=$1', [roomId]))[0];

async function fixture() {
  const owner = await register(), group = await createGroup(owner, 'Night owls');
  const member = await addMember(group.id, owner);
  const { room } = (await api.post(gurl(group.id, '/room')).set(owner.auth).expect(201)).body;
  const ids = { roomId: room.id as string };
  let sessionId = '';
  async function enter(who: Account, lurk = false) {
    if (!lurk) await api.post('/api/rooms/' + room.id + '/join').set(who.auth).expect(200);
    const socket = await connect(who.token);
    const ack = await ask(socket, 'room:join', { ...ids, lurk });
    expect(ack).toMatchObject({ ok: true, data: { groupId: group.id } });
    sessionId ||= ack.data.sessionId;
    return socket;
  }
  return { owner, group, member, ids, enter, session: () => sessionId };
}

test.each(['leaves', 'is removed by the owner', 'is removed by a moderator'])(
  'a member who %s is taken out of the room, with every tab', async (how) => {
    const { owner, group, member, ids, enter, session } = await fixture();
    const moderator = await addMember(group.id, owner, 'moderator');
    const observer = await enter(owner);
    const tabs = [await enter(member), await enter(member), await enter(member, true)];
    await api.patch('/api/rooms/' + ids.roomId + '/members/' + member.user.id).set(owner.auth)
      .send({ role: 'moderator' }).expect(200);
    const removed = tabs.map(tab => { const event = vi.fn(); tab.on('member:removed', event); return event; });
    const left = waitFor(observer, 'participant:left');
    const presence = vi.fn(), leak = vi.fn();
    observer.on('room:presence', presence).on('member:removed', leak);
    if (how === 'leaves') await api.post(gurl(group.id, '/leave')).set(member.auth).expect(200);
    else await api.delete(gurl(group.id, '/members/' + member.user.id))
      .set((how.endsWith('owner') ? owner : moderator).auth).expect(200);
    expect(await left).toMatchObject({ userId: member.user.id });
    expect(await memberRow(ids.roomId, member)).toEqual({ role: 'member', member_status: 'left' });
    expect(await openStays(ids.roomId, member)).toEqual([]);
    for (const [i, tab] of tabs.entries()) {
      expect(await ask(tab, 'chat:send', { ...ids, sessionId: session(), body: 'hi' })).toMatchObject({ code: 'NOT_IN_ROOM' });
      expect(removed[i]).toHaveBeenCalledExactlyOnceWith({ roomId: ids.roomId, userId: member.user.id, reason: 'left_group' });
      expect(tab.connected).toBe(true);
    }
    expect(await ask(tabs[0], 'room:join', ids)).toMatchObject({ ok: false, code: 'INVITE_REQUIRED' });
    expect(presence.mock.lastCall?.[0].participants).toEqual([expect.objectContaining({ userId: owner.user.id })]);
    expect(leak).not.toHaveBeenCalled();
  });

test('a hand-over while both are inside moves the host, and the new host may close', async () => {
  const { owner, group, member, ids, enter } = await fixture();
  const tabs = [await enter(owner), await enter(member)];
  const updates = vi.fn(), controllers = vi.fn();
  tabs[1].on('participant:updated', updates).on('room:controller', controllers);
  await api.put(gurl(group.id, '/owner')).set(owner.auth).send({ userId: member.user.id }).expect(200);
  await vi.waitFor(() => {
    for (const [who, role] of [[member, 'host'], [owner, 'member']] as const)
      expect(updates).toHaveBeenCalledWith(expect.objectContaining(
        { participant: expect.objectContaining({ userId: who.user.id, role }) }));
    expect(controllers).toHaveBeenLastCalledWith({ roomId: ids.roomId, controllerUserId: member.user.id });
  });
  expect(await theRoom(ids.roomId)).toMatchObject({ host_user_id: member.user.id });
  expect(await memberRow(ids.roomId, owner)).toEqual({ role: 'member', member_status: 'active' });
  expect(await memberRow(ids.roomId, member)).toEqual({ role: 'host', member_status: 'active' });
  await api.post('/api/rooms/' + ids.roomId + '/close').set(owner.auth).expect(403);
  await api.post('/api/rooms/' + ids.roomId + '/close').set(member.auth).expect(200);
});

test('deleting the account of the owner hands the room over', async () => {
  const { owner, member, ids, enter } = await fixture();
  const tab = await enter(member);
  const controller = vi.fn();
  tab.on('room:controller', controller);
  await api.delete('/api/users/me').set(owner.auth).send({ password: 'password' }).expect(200);
  expect(await theRoom(ids.roomId)).toMatchObject({ status: 'active', host_user_id: member.user.id });
  expect(await memberRow(ids.roomId, member)).toEqual({ role: 'host', member_status: 'active' });
  await vi.waitFor(() => expect(controller).toHaveBeenLastCalledWith({ roomId: ids.roomId, controllerUserId: member.user.id }));
});

test('deleting the group closes the room and keeps it and its sessions', async () => {
  const { owner, group, member, ids, enter } = await fixture();
  await api.post(gurl(group.id, '/leave')).set(member.auth).expect(200);
  const tab = await enter(owner);
  const closed = waitFor(tab, 'room:closed');
  await api.post(gurl(group.id, '/leave')).set(owner.auth).expect(200);
  expect(await closed).toMatchObject({ roomId: ids.roomId });
  expect(await theRoom(ids.roomId)).toMatchObject({ status: 'archived', group_id: null });
  expect(await rows('SELECT 1 FROM room_sessions WHERE room_id=$1 AND ended_at IS NOT NULL', [ids.roomId])).toHaveLength(1);
  expect(await rows('SELECT 1 FROM session_participants p JOIN room_sessions s ON s.id=p.session_id WHERE s.room_id=$1',
    [ids.roomId])).toHaveLength(1);
});

test.each([false, true])('a removal against a room:join in flight (silent: %s) never leaves them inside', async (lurk) => {
  const { owner, group, member, ids } = await fixture();
  if (!lurk) await api.post('/api/rooms/' + ids.roomId + '/join').set(member.auth).expect(200);
  const socket = await connect(member.token);
  const removedEvent = vi.fn();
  socket.on('member:removed', removedEvent);
  const locker = await db.connect();
  const blocked = (n: number) => vi.waitFor(async () => {
    const [result] = await rows(
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'", []);
    expect(result.n).toBe(n);
  }, 2500);
  let joining: Promise<unknown> | undefined;
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM study_rooms WHERE id=$1 FOR UPDATE', [ids.roomId]);
    joining = ask(socket, 'room:join', { ...ids, lurk });
    await blocked(1);
    const removal = api.delete(gurl(group.id, '/members/' + member.user.id)).set(owner.auth).then(res => res.status);
    await blocked(2);
    await locker.query('COMMIT');
    await joining;
    expect(await removal).toBe(200);
    expect(await ask(socket, 'room:leave', ids)).toMatchObject({ code: 'NOT_IN_ROOM' });
    expect(await openStays(ids.roomId, member)).toEqual([]);
    expect(await ask(socket, 'room:join', { ...ids, lurk })).toMatchObject({ code: 'INVITE_REQUIRED' });
  } finally {
    await locker.query('ROLLBACK');
    locker.release();
    await joining;
  }
});

test('when the room cannot follow, the group does not change either', async () => {
  const { owner, group, member, ids, enter } = await fixture();
  await enter(owner);
  await enter(member);
  const before = async () => [await roster(group.id), await theRoom(ids.roomId), await memberRow(ids.roomId, member),
    await rows('SELECT name FROM study_groups WHERE id=$1', [group.id]), (await openStays(ids.roomId, member)).length];
  const expected = await before();
  try {
    await db.query(`CREATE FUNCTION refuse033() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$;
      CREATE TRIGGER refuse033_member BEFORE UPDATE ON room_members FOR EACH ROW EXECUTE FUNCTION refuse033();
      CREATE TRIGGER refuse033_room BEFORE UPDATE ON study_rooms FOR EACH ROW EXECUTE FUNCTION refuse033()`);
    await api.delete(gurl(group.id, '/members/' + member.user.id)).set(owner.auth).expect(500);
    await api.post(gurl(group.id, '/leave')).set(member.auth).expect(500);
    await api.put(gurl(group.id, '/owner')).set(owner.auth).send({ userId: member.user.id }).expect(500);
    await api.patch(gurl(group.id)).set(owner.auth).send({ name: 'Early birds' }).expect(500);
  } finally {
    await db.query('DROP FUNCTION IF EXISTS refuse033 CASCADE');
  }
  expect(await before()).toEqual(expected);
});
