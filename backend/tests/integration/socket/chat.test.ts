import { test, expect, vi } from 'vitest';
import { setup, expectNoEvent } from '../../helpers/socket.ts';
import { db, iso } from '../../helpers/fixtures.ts';
import { requests } from '../../helpers/gemini-fetch.ts';
test('trim, persist and trigger a challenge on the fifth discussion message', async () => {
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
        id: expect.stringMatching(/^msg-/),
        createdAt: iso,
        body: 'hi ' + i,
        senderName: 'Ada',
        senderUserId: account.user.id,
        senderAvatarUrl: account.user.avatarUrl,
        messageType: 'text',
      });
    }
    expect(await both('ai:room:new')).toMatchObject({ ...ids, body: 'canned' });
    expect(requests[0].contents[0].parts[0].text).toContain('Introduce a challenging counterpoint');
    expect(
      (await db.query("SELECT id FROM room_messages WHERE room_id=$1 AND message_type='text'", [ids.roomId]))
        .rowCount,
    ).toBe(5);
  } finally {
    random.mockRestore();
  }
});
