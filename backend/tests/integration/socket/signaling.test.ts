import { test, expect } from 'vitest';
import { register } from '../../helpers/fixtures.ts';
import { setup, expectNoEvent, waitFor, connect } from '../../helpers/socket.ts';
test('only the target receives SDP and ICE', async () => {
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
        expect(waitFor(guest, event)).resolves.toEqual({ roomId, sourceSocketId: host.id, ...data }),
        expectNoEvent(host, event),
        expectNoEvent(observer, event),
      ]);
    }
});
