import { Socket } from 'socket.io';
import { expect, test, vi } from 'vitest';
import { logs, restart, runJob } from '../../helpers/boot.ts';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

type Client = Awaited<ReturnType<typeof connect>>;
const send = (tab: Client, event: string, input: object) => tab.timeout(5000).emitWithAck(event, input);

async function fixture() {
  const owner = await register(), viewer = await register(), member = await register();
  const { id: roomId, activeSessionId: sessionId } = await createRoom(owner);
  const ids = { roomId, sessionId };
  const path = '/api/rooms/' + roomId;
  await api.post(path + '/join').set(member.auth).expect(200);
  const [host, watch, seat] = await Promise.all([owner, viewer, member].map(user => connect(user.token)));
  const join = (tab: Client, lurk = false, inviteCode?: string) =>
    send(tab, 'room:join', { ...ids, lurk, inviteCode });
  const switchPreview = (enabled: boolean, tab = host, requestId = crypto.randomUUID()) =>
    send(tab, 'room:preview:set', { roomId, requestId, enabled });
  return { ids, roomId, path, owner, viewer, member, host, watch, seat, join, switchPreview };
}

test('host arrival and reload deliver the deduplicated list privately, with name updates and removals', async () => {
  const { roomId, viewer, host, owner, watch, seat, join } = await fixture();
  const name = 'Private watcher';
  await api.put('/api/users/profile').set(viewer.auth).send({ displayName: name }).expect(200);
  const offset = logs().length;
  const publicEvents = vi.fn(), hostList = vi.fn();
  seat.onAny(publicEvents);
  host.on('room:watchers', hostList);
  await join(seat);
  const other = await connect(viewer.token);
  for (const tab of [watch, other])
    expect(await join(tab, true)).toMatchObject({ ok: true, data: { viewerCount: 1 } });
  expect(await join(host)).toMatchObject({ ok: true, data: {
    viewerCount: 1, previewEnabled: true, previewRevision: 0, previewPending: false,
  } });
  const list = (displayName: string) => ({ roomId, revision: expect.any(Number),
    watchers: [{ userId: viewer.user.id, displayName }] });
  expect(hostList).toHaveBeenLastCalledWith(list(name));
  const first = hostList.mock.lastCall![0].revision;
  await api.put('/api/users/profile').set(viewer.auth).send({ displayName: 'Renamed watcher' }).expect(200);
  await runJob('watch');
  await vi.waitFor(() => expect(hostList).toHaveBeenLastCalledWith(list('Renamed watcher')));
  expect(hostList.mock.lastCall![0].revision).toBeGreaterThan(first);
  const reload = await connect(owner.token);
  const replay = waitFor(reload, 'room:watchers');
  await join(reload);
  expect(await replay).toEqual(list('Renamed watcher'));
  await send(watch, 'room:leave', { roomId });
  expect((await join(seat)).data.viewerCount).toBe(1);
  const empty = waitFor(host, 'room:watchers');
  await send(other, 'room:leave', { roomId });
  expect(await empty).toEqual({ roomId, revision: expect.any(Number), watchers: [] });
  expect((await join(seat)).data.viewerCount).toBe(0);
  expect(JSON.stringify(publicEvents.mock.calls)).not.toContain(viewer.user.id);
  expect(JSON.stringify(publicEvents.mock.calls)).not.toContain('room:watchers');
  expect(JSON.stringify(publicEvents.mock.calls)).not.toContain('Renamed watcher');
  expect(logs().slice(offset).filter(line => line.roomId === roomId).map(line => line.userId)).not.toContain(viewer.user.id);
  expect((await db.query('SELECT 1 FROM session_participants WHERE user_id=$1', [viewer.user.id])).rowCount).toBe(0);
});

test('host switch persists, ejects all Watch tabs, keeps seats and timer, and never re-enters automatically', async () => {
  const { ids, roomId, path, owner, viewer, host, watch, seat, join, switchPreview } = await fixture();
  await join(host);
  await join(seat);
  await join(watch, true);
  const other = await connect(viewer.token);
  await join(other, true);
  expect(await send(watch, 'participant:media', { roomId, isMicOn: true, isCameraOn: true }))
    .toMatchObject({ code: 'READ_ONLY' });
  expect(await send(watch, 'webrtc:offer', { roomId, targetSocketId: seat.id, description: { type: 'offer' } }))
    .toMatchObject({ code: 'READ_ONLY' });
  await send(host, 'pomodoro:start', ids);
  expect(await switchPreview(false, seat)).toMatchObject({ code: 'NOT_HOST' });
  expect(await send(host, 'room:preview:set', { roomId, requestId: crypto.randomUUID(), enabled: false, host: true }))
    .toMatchObject({ code: 'INVALID_INPUT' });
  const command = crypto.randomUUID();
  const ended = [watch, other].map(tab => waitFor(tab, 'room:watch-ended'));
  const update = waitFor(seat, 'room:preview');
  const disabled = { enabled: false, revision: 1, pending: false };
  expect(await switchPreview(false, host, command)).toEqual({ ok: true, data: disabled });
  expect(await Promise.all(ended)).toEqual([{ roomId }, { roomId }]);
  expect(await update).toEqual({ roomId, ...disabled });
  expect(await switchPreview(false, host, command)).toEqual({ ok: true, data: disabled });
  expect(await switchPreview(true, host, command)).toMatchObject({ code: 'INVALID_STATE' });
  expect((await api.get(path + '/preview').set(viewer.auth).expect(200)).body.silent.allowed).toBe(false);
  expect((await api.post(path + '/join').set(viewer.auth).send({ silent: true })).status).toBe(403);
  expect(await join(watch, true)).toMatchObject({ ok: false });
  expect((await join(seat)).data).toMatchObject({ previewEnabled: false, previewRevision: 1, viewerCount: 0,
    timer: { status: 'running' } });
  await restart();
  const back = await connect(owner.token), retry = await connect(viewer.token);
  expect((await join(back)).data).toMatchObject({ previewEnabled: false, previewRevision: 1, previewPending: false });
  expect(await join(retry, true)).toMatchObject({ ok: false });
  expect(await switchPreview(true, back)).toEqual({ ok: true, data: { enabled: true, revision: 2, pending: false } });
  expect(await send(retry, 'room:leave', ids)).toMatchObject({ code: 'NOT_IN_ROOM' });
  expect(await join(retry, true)).toMatchObject({ ok: true });
});

test('competing roles and rooms require explicit departure from the last tab', async () => {
  const { ids, roomId, path, owner, viewer, member, watch, seat, join } = await fixture();
  const other = await connect(member.token);
  const attempts = await Promise.all([join(seat), join(other, true)]);
  expect(attempts.map(ack => ack.ok).sort()).toEqual([false, true]);
  expect(attempts.find(ack => !ack.ok)).toMatchObject({ code: 'INVALID_STATE' });
  const winner = attempts[0].ok ? seat : other;
  const sibling = await connect(member.token);
  const lurk = winner === other;
  expect(await join(sibling, lurk)).toMatchObject({ ok: true });
  const secondRoom = await createRoom(owner);
  expect(await send(winner, 'room:join', { roomId: secondRoom.id, lurk: true })).toMatchObject({ code: 'INVALID_STATE' });
  expect(await join(winner, !lurk)).toMatchObject({ code: 'INVALID_STATE' });
  await send(winner, 'room:leave', ids);
  expect(await join(winner, !lurk)).toMatchObject({ code: 'INVALID_STATE' });
  await send(sibling, 'room:leave', ids);
  expect(await join(winner, !lurk)).toMatchObject({ ok: true });
  await join(watch, true);
  expect((await api.post(path + '/join').set(viewer.auth).send().expect(409)).body.code).toBe('INVALID_STATE');
  expect(await send(watch, 'room:leave', { roomId })).toEqual({ ok: true });
});

test('committed privacy and host changes clear the former host and end ordinary Watch only', async () => {
  const { roomId, path, owner, member, viewer, host, watch, seat, join, switchPreview } = await fixture();
  await join(host);
  await join(seat);
  await join(watch, true);
  const clear = waitFor(host, 'room:watchers'), list = waitFor(seat, 'room:watchers');
  await db.query('UPDATE study_rooms SET host_user_id=$2 WHERE id=$1', [roomId, member.user.id]);
  await runJob('watch');
  expect(await clear).toMatchObject({ watchers: [] });
  expect(await list).toMatchObject({ watchers: [{ userId: viewer.user.id, displayName: 'Ada' }] });
  expect(await switchPreview(false)).toMatchObject({ code: 'NOT_HOST' });
  const ended = waitFor(watch, 'room:watch-ended');
  await db.query("UPDATE study_rooms SET visibility='private' WHERE id=$1", [roomId]);
  await runJob('watch');
  expect(await ended).toEqual({ roomId });
  expect(await join(seat)).toMatchObject({ ok: true });
  expect(await join(watch, true)).toMatchObject({ code: 'INVITE_REQUIRED' });
  // An invite still grants the existing private, read-only entry path.
  await db.query('UPDATE study_rooms SET host_user_id=$2 WHERE id=$1', [roomId, owner.user.id]);
  const invite = (await api.post(path + '/invites').set(owner.auth).expect(201)).body.invite;
  expect(await join(watch, true, invite.code)).toMatchObject({ ok: true });
});

test('disable and re-enable during Watch admission invalidate the earlier revision', async () => {
  const { host, watch, roomId, join, switchPreview } = await fixture();
  await join(host);
  const snapshots = vi.fn();
  watch.on('room:snapshot', snapshots);
  const original = Socket.prototype.join;
  const spy = vi.spyOn(Socket.prototype, 'join').mockImplementation(async function (this: Socket, rooms) {
    await original.call(this, rooms);
    if (rooms === roomId) {
      expect((await switchPreview(false)).ok).toBe(true);
      expect((await switchPreview(true)).ok).toBe(true);
    }
  });
  try {
    expect(await join(watch, true)).toMatchObject({ code: 'INVALID_STATE' });
    expect(snapshots).not.toHaveBeenCalled();
    expect(await send(watch, 'room:leave', { roomId })).toMatchObject({ code: 'NOT_IN_ROOM' });
  } finally { spy.mockRestore(); }
  expect(await join(watch, true)).toMatchObject({ ok: true });
});


test('controller cannot change preview and a request is bound to the host tab and room visit', async () => {
  const { ids, roomId, owner, host, seat, join, switchPreview } = await fixture();
  await join(host);
  await join(seat);
  const tab = await connect(owner.token);
  await join(tab);
  const request = crypto.randomUUID();
  expect(await switchPreview(true, host, request)).toMatchObject({ ok: true });
  expect(await switchPreview(true, tab, request)).toMatchObject({ code: 'INVALID_STATE' });
  await send(host, 'room:leave', ids);
  await join(host);
  expect(await switchPreview(true, host, request)).toMatchObject({ code: 'INVALID_STATE' });
  await send(host, 'room:leave', ids);
  await send(tab, 'room:leave', ids);
  await db.query(
    `UPDATE session_participants
     SET joined_at=joined_at-interval '121 seconds', last_seen_at=last_seen_at-interval '121 seconds',
         left_at=left_at-interval '121 seconds'
     WHERE session_id=$1 AND user_id=$2`, [ids.sessionId, owner.user.id]);
  expect(await send(seat, 'room:phase:set', { roomId, phase: 'SOLUTION' })).toMatchObject({ ok: true });
  expect(await switchPreview(false, seat)).toMatchObject({ code: 'NOT_HOST' });
});
