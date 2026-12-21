import { test, expect } from 'vitest';
import { setup, expectNoEvent, connect, waitFor } from '../../helpers/socket.ts';
import { iso } from '../../helpers/fixtures.ts';
test('anonymous live payload, join snapshot and upvote toggle', async () => {
  const { account, host, guest, ids, both } = await setup();
  const { roomId } = ids;
  host.emit('question:ask', { roomId, body: ' ' });
  await expectNoEvent(guest, 'question:new');
  host.emit('question:ask', { roomId, body: ' why? ', isAnonymous: true });
  const q = await both('question:new');
  expect(q).toEqual({
    id: expect.stringMatching(/^q-/),
    body: 'why?',
    senderName: 'Anonymous',
    isAnonymous: true,
    voteCount: 0,
    createdAt: iso,
  });
  for (const voteCount of [1, 0]) {
    guest.emit('question:upvote', { roomId, questionId: q.id });
    expect(await both('question:upvoted')).toEqual({ roomId, questionId: q.id, voteCount });
  }
  const observer = await connect(account.token);
  observer.emit('room:join', { ...ids, lurk: true });
  expect((await waitFor(observer, 'room:joined')).questions).toEqual([
    { ...q, senderUserId: account.user.id, voters: {} },
  ]);
});
