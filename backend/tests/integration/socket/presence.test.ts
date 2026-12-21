import { test, expect } from 'vitest';
import { setup, expectNoEvent, connect } from '../../helpers/socket.ts';
test('membership, status and media changes broadcast to room', async () => {
  const {
    account,
    host,
    ids: { roomId },
    both,
  } = await setup();
  const outsider = await connect(account.token);
  for (const event of ['participant:status', 'participant:media', 'participant:screen-share']) {
    outsider.emit(event, { roomId, status: 'coding' });
    await expectNoEvent(host, event);
  }
  host.emit('participant:status', { roomId, status: 'bad' });
  await expectNoEvent(host, 'participant:status');
  host.emit('participant:status', { roomId, status: 'coding' });
  expect(await both('participant:status')).toEqual({
    roomId,
    socketId: host.id,
    userId: account.user.id,
    status: 'coding',
  });
  host.emit('participant:media', { roomId, isMicOn: true, isCameraOn: true });
  const media = await both('participant:media');
  expect(media).toMatchObject({
    roomId,
    participant: {
      socketId: host.id,
      isMicOn: true,
      isCameraOn: true,
      status: 'coding',
      isScreenSharing: false,
    },
  });
  host.emit('participant:screen-share', { roomId, isScreenSharing: true });
  expect(await both('participant:screen-share')).toEqual({
    roomId,
    participant: { ...(media.participant as object), isScreenSharing: true },
  });
});
