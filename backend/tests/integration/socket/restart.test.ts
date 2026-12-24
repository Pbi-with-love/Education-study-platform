import { expect, test } from 'vitest';
import { restart } from '../../helpers/boot.ts';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';

test('restart drains disconnects and returns full offline profiles on the same stays', async () => {
  const owner = await register();
  const member = await register();
  const room = await createRoom(owner);
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  await api.post('/api/rooms/' + room.id + '/join').set(member.auth).expect(200);
  const join = async (token: string) => (await connect(token)).timeout(3000).emitWithAck('room:join', ids);
  await join(owner.token);
  await join(member.token);
  const rows = async () => (await db.query(
    'SELECT id,left_at,last_seen_at FROM session_participants WHERE session_id=$1 ORDER BY id',
    [ids.sessionId])).rows;
  const before = await rows();
  await db.query("UPDATE user_profiles SET headline='Away',level=3 WHERE user_id=$1", [member.user.id]);
  await restart();
  expect((await rows()).every((r, i) => +r.last_seen_at > +before[i].last_seen_at)).toBe(true);
  const { data } = await join(owner.token);
  expect(data.participants).toHaveLength(2);
  expect(data.participants).toContainEqual({
    userId: member.user.id, username: member.user.username, displayName: 'Ada', avatarUrl: member.user.avatarUrl,
    headline: 'Away', level: 3, role: 'member', connected: false, socketId: null, status: 'reading',
    isCameraOn: false, isMicOn: false, isScreenSharing: false,
  });
  expect((await join(member.token)).data.sessionId).toBe(ids.sessionId);
  expect((await rows()).filter((r) => !r.left_at).map((r) => r.id)).toEqual(before.map((r) => r.id));
});
