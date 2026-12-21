import { test, expect } from 'vitest';
import { setup, expectNoEvent } from '../../helpers/socket.ts';
import { message } from '../../helpers/fixtures.ts';
test('only valid persisted reactions broadcast', async () => {
  const { account, host, guest, ids, both } = await setup();
  const payload = { roomId: ids.roomId, messageId: await message(ids.roomId, ids.sessionId), reaction: '🔥' };
  host.emit('reaction:send', { ...payload, reaction: 'bad' });
  host.emit('reaction:send', { ...payload, messageId: 'msg-temp' });
  await expectNoEvent(guest, 'reaction:new');
  host.emit('reaction:send', payload);
  expect(await both('reaction:new')).toEqual({ ...payload, userId: account.user.id, username: 'Ada' });
  host.emit('reaction:remove', payload);
  expect(await both('reaction:removed')).toEqual({ ...payload, userId: account.user.id });
});
