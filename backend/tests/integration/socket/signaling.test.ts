import { test, expect } from 'vitest';
import { register } from '../../helpers/fixtures.ts';
import { setup, expectNoEvent, waitFor, connect } from '../../helpers/socket.ts';
test('retired SDP and ICE never reach the target or any other recipient', async () => {
  const {
    host,
    guest,
    ids: { roomId },
  } = await setup();
  const observer = await connect((await register()).token);
  observer.emit('room:join', { roomId, sessionId: crypto.randomUUID(), lurk: true });
  await waitFor(observer, 'room:joined');
  for (const prefix of ['webrtc', 'screen-share'])
    for (const action of ['offer', 'answer', 'ice-candidate']) {
      const event = prefix + ':' + action;
      const data =
        action === 'ice-candidate'
          ? { candidate: { candidate: 'ice' } }
          : { description: { type: action, sdp: 'sdp' } };
      host.emit(event, { targetSocketId: guest.id, roomId, ...data });
      await Promise.all([
        expectNoEvent(guest, event),
        expectNoEvent(host, event),
        expectNoEvent(observer, event),
      ]);
    }
});

test('legacy participant events and room join flags cannot alter the server snapshot', async () => {
  const { host, guest, ids: { roomId } } = await setup();
  const flags = { isMicOn: true, isCameraOn: true, isScreenSharing: true };
  const joined = await guest.timeout(2000).emitWithAck('room:join', { roomId, mediaState: flags });
  const actor = joined.data.participants.find((value: { socketId: string }) => value.socketId === guest.id);
  const silence = Promise.all(['participant:media', 'participant:screen-share'].flatMap(event =>
    [expectNoEvent(host, event), expectNoEvent(guest, event)]));
  guest.emit('participant:media', { roomId, ...flags });
  guest.emit('participant:screen-share', { roomId, ...flags });
  const snapshot = await host.timeout(2000).emitWithAck('room:join', { roomId });
  const off = { isMicOn: false, isCameraOn: false, isScreenSharing: false };
  expect(actor).toMatchObject(off);
  expect(snapshot.data.participants.find((value: { userId: string }) => value.userId === actor.userId))
    .toMatchObject(off);
  await silence;
});
