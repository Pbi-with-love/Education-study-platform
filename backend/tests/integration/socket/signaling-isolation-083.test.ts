import { expect, test, vi } from 'vitest';
import { createRoom, register } from '../../helpers/fixtures.ts';
import { connect, setup } from '../../helpers/socket.ts';

test('legacy signaling is ignored for all recipients, including a seated peer', async () => {
  const { host, guest, ids: { roomId } } = await setup();
  const foreignOwner = await register();
  const foreignRoom = await createRoom(foreignOwner);
  const foreign = await connect(foreignOwner.token);
  const idle = await connect((await register()).token);
  expect(await foreign.timeout(2000).emitWithAck('room:join', { roomId: foreignRoom.id }))
    .toMatchObject({ ok: true, data: { isLurker: false } });

  const tabs = [host, guest, foreign, idle];
  const received = vi.fn();
  for (const tab of tabs) {
    tab.onAny((event, payload) => {
      if (event.startsWith('webrtc:') || event.startsWith('screen-share:')) received(event, payload);
    });
  }

  for (const prefix of ['webrtc', 'screen-share']) {
    for (const action of ['offer', 'answer', 'ice-candidate']) {
      const event = prefix + ':' + action;
      const data = action === 'ice-candidate'
        ? { candidate: { candidate: 'ice' } }
        : { description: { type: action, sdp: 'sdp' } };
      for (const tab of tabs) host.emit(event, { roomId, targetSocketId: tab.id, ...data });
    }
  }

  // A round trip on each connection delivers any earlier packets before the assertion.
  await Promise.all(tabs.map(tab => tab.timeout(2000).emitWithAck('room:leave', {})));
  expect(received).not.toHaveBeenCalled();
});
