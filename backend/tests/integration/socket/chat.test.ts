import { test, expect, vi } from 'vitest';
import { setup, expectNoEvent } from '../../helpers/socket.ts';
import { db, iso } from '../../helpers/fixtures.ts';
test('trim and persist five discussion messages', async () => {
  const { account, host, ids, both } = await setup();
  host.emit('chat:send', { ...ids, body: ' ' });
  await expectNoEvent(host, 'chat:new');
  host.emit('room:phase:set', { ...ids, phase: 'DISCUSSION' });
  await both('room:phase:changed');
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.1);
  try {
    for (let i = 1; i <= 5; i++) {
      host.emit('chat:send', { ...ids, body: ' hi ' + i + ' ' });
      expect(await both('chat:new')).toEqual({
        ...ids,
        id: expect.stringMatching(/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/),
        createdAt: iso,
        body: 'hi ' + i,
        senderName: 'Ada',
        senderUserId: account.user.id,
        questionId: null, mentions: [], senderAvatarUrl: account.user.avatarUrl,
        messageType: 'text',
        clientMessageId: null,
      });
    }
    await vi.waitFor(
      async () => {
        expect(
          (await db.query("SELECT id FROM room_messages WHERE room_id=$1 AND message_type='text'", [ids.roomId]))
            .rowCount,
        ).toBe(5);
      },
      { timeout: 3000 },
    );
  } finally {
    random.mockRestore();
  }
});
