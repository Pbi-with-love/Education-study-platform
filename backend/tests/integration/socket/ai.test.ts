import { test, expect } from 'vitest';
import { setup, expectNoEvent, waitFor } from '../../helpers/socket.ts';
import { requests } from '../../helpers/gemini-fetch.ts';
import { iso } from '../../helpers/fixtures.ts';
test('cold start, host question, room context and private history', async () => {
  const { account, host, guest, ids, both } = await setup();
  guest.emit('ai:room:ask', { ...ids, body: 'blocked' });
  await expectNoEvent(host, 'ai:room:new');
  const reply = {
    ...ids,
    id: expect.stringMatching(/^ai-/),
    createdAt: iso,
    senderUserId: null,
    senderName: 'NexusAI',
    senderAvatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=nexus-ai',
    body: 'canned',
    messageType: 'ai',
  };
  expect(await both('ai:room:new')).toEqual(reply);
  expect(requests[0].systemInstruction.parts[0].text).toContain('an intelligent study assistant');
  expect(requests[0].contents[0].parts[0].text).toContain('Participants: 1');
  const question = both('ai:room:new'),
    answer = both('ai:room:new', 2);
  host.emit('ai:room:ask', { ...ids, body: ' help ' });
  expect(await question).toEqual({
    id: expect.stringMatching(/^q-/),
    body: 'help',
    createdAt: iso,
    senderName: 'Ada',
    senderAvatarUrl: account.user.avatarUrl,
    isQuestion: true,
  });
  expect(await answer).toEqual(reply);
  expect(requests[1].contents.map((c) => c.parts[0].text)).toEqual([
    expect.stringMatching(/^A student just joined/),
    'canned',
    '[Context]\nRoom: "Graphs"\nCurrent phase: PROBLEM\nRecent chat:\nAda: help\n\n[Event/Message]\nAda is directly asking: "help"',
  ]);
  const silent = expectNoEvent(guest, 'ai:private:new');
  for (let i = 0; i < 12; i++) {
    host.emit('ai:private:ask', { body: ' private ' + i });
    expect(await waitFor(host, 'ai:private:new')).toEqual({
      id: expect.stringMatching(/^priv-/),
      body: 'canned',
      createdAt: iso,
    });
  }
  await silent;
  expect(requests[2].systemInstruction.parts[0].text).toContain('a personal AI tutor');
  expect(requests[2].contents).toHaveLength(1);
  expect(requests.at(-1)?.contents).toHaveLength(21);
  expect(requests.at(-1)?.contents[0].parts[0].text).toBe('private 1');
});
