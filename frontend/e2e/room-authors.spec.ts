import { expect, test, type Page } from '@playwright/test';
import type { Question, RoomSnapshot } from '@nexus/contracts';
import { joinFromLobby } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { fixtureOtherUser, fixturePublicRoom, fixtureUser } from '../tests/helpers/fixtures';

const SAM_USER = {
  id: 'user-3',
  username: 'samlee',
  displayName: 'Sam Lee',
  avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=sam',
};

function makeFixtureData(): {
  messages: RoomSnapshot['messages'];
  questions: Question[];
} {
  const mayaMsg1: RoomSnapshot['messages'][number] = {
    id: 'm-maya-1',
    body: 'Use a priority queue for Dijkstra.',
    messageType: 'text',
    createdAt: '2026-12-20T10:01:00.000Z',
    senderUserId: fixtureOtherUser.id,
    senderName: fixtureOtherUser.displayName,
    senderAvatarUrl: fixtureOtherUser.avatarUrl,
    reactions: [{ reaction: '👍', userId: fixtureUser.id, username: fixtureUser.username }],
    questionId: 'q-anon-1',
  };
  const mayaMsg2: RoomSnapshot['messages'][number] = {
    id: 'm-maya-2',
    body: 'Second batch follow-up tip.',
    messageType: 'text',
    createdAt: '2026-12-20T10:02:00.000Z',
    senderUserId: fixtureOtherUser.id,
    senderName: fixtureOtherUser.displayName,
    senderAvatarUrl: fixtureOtherUser.avatarUrl,
    reactions: [],
    questionId: null,
  };
  const samMsg: RoomSnapshot['messages'][number] = {
    id: 'm-sam-1',
    body: 'Adjacency list keeps memory tight.',
    messageType: 'text',
    createdAt: '2026-12-20T10:03:00.000Z',
    senderUserId: SAM_USER.id,
    senderName: SAM_USER.displayName,
    senderAvatarUrl: SAM_USER.avatarUrl,
    reactions: [],
    questionId: null,
  };
  const anonQuestion: Question = {
    id: 'q-anon-1',
    body: 'How do we pick the next shortest-path node?',
    isAnonymous: true,
    author: null,
    createdAt: '2026-12-20T10:00:30.000Z',
    voteCount: 3,
    answerCount: 1,
    acceptedAnswer: {
      messageId: mayaMsg1.id,
      body: mayaMsg1.body,
      createdAt: mayaMsg1.createdAt,
      senderUserId: fixtureOtherUser.id,
      senderName: fixtureOtherUser.displayName,
      senderAvatarUrl: fixtureOtherUser.avatarUrl,
    },
  };

  return { messages: [mayaMsg1, mayaMsg2, samMsg], questions: [anonQuestion] };
}

async function loginAndEnterRoom(page: Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();

  await page.goto('/rooms');
  await expect(page.getByText('DSA - Graph Sprint')).toBeVisible();
  await joinFromLobby(page);
  await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
}

async function openChatPane(page: Page, width: number) {
  if (width < 1024) {
    await page
      .getByRole('navigation', { name: 'Study room views' })
      .getByRole('button', { name: /^Chat$/i })
      .click();
  } else {
    await page.getByRole('tab', { name: /^Chat$/i }).click();
  }
}

async function openQuestionsPane(page: Page, width: number) {
  if (width < 1024) {
    await page
      .getByRole('navigation', { name: 'Study room views' })
      .getByRole('button', { name: /Questions/i })
      .click();
  } else {
    await page.getByRole('tab', { name: /Questions/i }).click();
  }
}

test.describe('Spec 060: Clear names in open room chats', () => {
  for (const vp of [
    { label: '1440', width: 1440, height: 900 },
    { label: '1024', width: 1024, height: 768 },
    { label: '375', width: 375, height: 812 },
  ]) {
    test(`clears message and accepted answer authors live without reload at ${vp.label}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const { messages, questions } = makeFixtureData();
      await installMockApi(page, { initialJoinMessages: messages });
      const sock = await installFakeSocketIo(page, { messages, questions });

      await loginAndEnterRoom(page);
      await openChatPane(page, vp.width);

      const mayaRow1 = page.locator('[data-message-id="m-maya-1"]');
      const mayaRow2 = page.locator('[data-message-id="m-maya-2"]');
      const samRow = page.locator('[data-message-id="m-sam-1"]');

      await expect(mayaRow1.getByText('Maya Chen')).toBeVisible();
      await expect(mayaRow1.locator('img')).toHaveAttribute('src', fixtureOtherUser.avatarUrl);
      await expect(samRow.getByText('Sam Lee')).toBeVisible();
      await expect(samRow.locator('img')).toHaveAttribute('src', SAM_USER.avatarUrl);

      // Verify accepted answer before event
      await openQuestionsPane(page, vp.width);
      const qCard = page.locator('[data-question-id="q-anon-1"]');
      await qCard.getByRole('button', { name: /1 answer/i }).click();
      const accepted = qCard.locator('[data-answer-id="m-maya-1"]');
      await expect(accepted.getByText('Maya Chen')).toBeVisible();
      await expect(qCard.getByText('Anonymous')).toBeVisible();

      // Deliver batch 1 + unrelated room event
      sock.emit('room:authors-cleared', {
        roomId: 'room-other',
        messageIds: ['m-sam-1'],
      });
      sock.emit('room:authors-cleared', {
        roomId: fixturePublicRoom.id,
        messageIds: ['m-maya-1', 'm-unloaded-99'],
      });

      // Accepted answer clears immediately without reload; anonymous asker stays anonymous
      await expect(accepted.getByText('Deleted user')).toBeVisible();
      await expect(accepted.getByText('Maya Chen')).toHaveCount(0);
      await expect(accepted.getByText('Use a priority queue for Dijkstra.')).toBeVisible();
      await expect(qCard.getByText('Anonymous')).toBeVisible();

      // Chat message clears name & avatar, keeps text & reaction; Sam stays intact
      await openChatPane(page, vp.width);
      await expect(mayaRow1.getByText('Deleted user')).toBeVisible();
      await expect(mayaRow1.getByText('Maya Chen')).toHaveCount(0);
      await expect(mayaRow1.locator('img')).not.toHaveAttribute('src', /.+/);
      await expect(mayaRow1.getByText('Use a priority queue for Dijkstra.')).toBeVisible();
      await expect(mayaRow1.getByRole('button', { name: /React with 👍 \(1\)/i })).toBeVisible();
      await expect(samRow.getByText('Sam Lee')).toBeVisible();
      await expect(samRow.locator('img')).toHaveAttribute('src', SAM_USER.avatarUrl);

      // Second batch clears m-maya-2 as well
      sock.emit('room:authors-cleared', {
        roomId: fixturePublicRoom.id,
        messageIds: ['m-maya-1', 'm-maya-2'],
      });
      await expect(mayaRow2.getByText('Deleted user')).toBeVisible();
      await expect(mayaRow2.locator('img')).not.toHaveAttribute('src', /.+/);
      await expect(samRow.getByText('Sam Lee')).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    });
  }
});
