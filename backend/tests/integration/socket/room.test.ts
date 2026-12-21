import { test, expect } from 'vitest';
import { setup, waitFor, expectNoEvent } from '../../helpers/socket.ts';
import { str, iso } from '../../helpers/fixtures.ts';
test('visible joins, silent lurkers, welcome, host phase, leave and disconnect', async () => {
  const { account, host, guest, ids, first, both } = await setup(false);
  const { roomId } = ids;
  const base = {
    ...ids,
    participants: [],
    selfSocketId: host.id,
    phase: 'PROBLEM',
    pomodoroState: null,
    questions: [],
    isLurker: false,
  };
  expect(first).toEqual(base);
  const participant = {
    socketId: host.id,
    userId: account.user.id,
    username: account.user.username,
    displayName: 'Ada',
    avatarUrl: account.user.avatarUrl,
    headline: account.user.headline,
    level: 1,
    isMicOn: false,
    isCameraOn: false,
    isScreenSharing: false,
    status: 'reading',
  };
  const other = { ...base, selfSocketId: guest.id, participants: [participant] };
  guest.emit('room:join', { roomId });
  await expectNoEvent(guest, 'room:joined');
  guest.emit('room:join', { ...ids, lurk: true });
  await Promise.all([
    expect(waitFor(guest, 'room:joined')).resolves.toEqual({ ...other, isLurker: true }),
    expectNoEvent(host, 'room:user-joined'),
    expectNoEvent(host, 'room:presence'),
  ]);
  guest.emit('room:leave', { roomId });
  await expectNoEvent(host, 'room:user-left');
  const joined = waitFor(guest, 'room:joined'),
    notice = waitFor(host, 'room:user-joined'),
    presence = both('room:presence'),
    welcome = both('ai:room:new'),
    silent = expectNoEvent(guest, 'room:user-joined');
  guest.emit('room:join', { ...ids, mediaState: { isMicOn: true } });
  expect(await joined).toEqual(other);
  expect(await notice).toEqual({
    roomId,
    participant: {
      ...participant,
      socketId: guest.id,
      userId: str,
      username: str,
      avatarUrl: str,
      isMicOn: true,
    },
  });
  expect(await presence).toEqual({ roomId, participants: [participant, (await notice).participant] });
  expect(await welcome).toEqual({
    ...ids,
    id: expect.stringMatching(/^ai-/),
    createdAt: iso,
    senderUserId: null,
    senderName: 'NexusAI',
    senderAvatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=nexus-ai',
    body: '👋 Welcome **Ada** to the room!',
    messageType: 'ai',
  });
  await silent;
  guest.emit('room:phase:set', { roomId, phase: 'SOLUTION' });
  host.emit('room:phase:set', { roomId, phase: 'invalid' });
  await expectNoEvent(host, 'room:phase:changed');
  host.emit('room:phase:set', { roomId, phase: 'DISCUSSION' });
  expect(await both('room:phase:changed')).toEqual({ roomId, phase: 'DISCUSSION' });
  for (const disconnect of [false, true]) {
    const left = waitFor(host, 'room:user-left'),
      remaining = waitFor(host, 'room:presence');
    const socketId = guest.id;
    if (disconnect) guest.disconnect();
    else guest.emit('room:leave', { roomId });
    expect(await left).toEqual({ roomId, socketId });
    expect(await remaining).toEqual({ roomId, participants: [participant] });
    if (!disconnect) {
      guest.emit('room:join', ids);
      await both('ai:room:new');
    }
  }
});
