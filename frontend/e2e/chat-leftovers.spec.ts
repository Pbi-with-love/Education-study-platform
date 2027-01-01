import { expect, test, type Page } from '@playwright/test';
import type { Question } from '@nexus/contracts';
import { joinFromLobby, leaveRoomButton, roomViews } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { fixtureOtherUser } from '../tests/helpers/fixtures';

const T0 = Date.parse('2026-12-20T10:00:00.000Z');

function messages(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `msg-init-${i + 1}`,
    questionId: null as string | null,
    body: `Init message ${i + 1}`,
    messageType: 'text',
    createdAt: new Date(T0 + (i + 1) * 1000).toISOString(),
    senderUserId: fixtureOtherUser.id,
    senderName: fixtureOtherUser.displayName,
    senderAvatarUrl: fixtureOtherUser.avatarUrl,
    reactions: [] as { reaction: string; userId: string; username: string }[],
  }));
}

async function loginAndEnterRoom(page: Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
  await page.getByRole('button', { name: /Study Room/i }).first().click();
  await joinFromLobby(page);
  await expect(leaveRoomButton(page)).toBeVisible();
}

const chatList = (page: Page) => page.locator('aside:has-text("Live Chat") .overflow-y-auto');

test.describe('Spec 027b leftovers', () => {
  for (const viewport of [
    { width: 375, height: 812 },
    { width: 1440, height: 900 },
  ]) {
    test(`"Retry" and "Delete" of a failed message at the bottom stay in view at ${viewport.width}px`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const socket = await installFakeSocketIo(page, { messages: messages(30) });
      await installMockApi(page);
      await loginAndEnterRoom(page);
      if (viewport.width < 1024) await roomViews(page).getByRole('button', { name: 'Chat', exact: true }).click();
      await expect(page.getByText('Init message 30', { exact: true })).toBeInViewport();

      socket.setChatAckMode('refuse', { code: 'RATE_LIMITED', message: 'Too many messages.' });
      await page.locator('#room-chat-input').fill('This one fails');
      await page.getByRole('button', { name: 'Send message' }).click();
      await expect(page.getByText('Not sent')).toBeAttached();

      const list = chatList(page);
      for (const name of [/^Retry$/i, /^Delete$/i]) {
        const button = list.getByRole('button', { name });
        await expect
          .poll(async () => {
            const listBox = (await list.boundingBox())!;
            const box = (await button.boundingBox())!;
            return box.y + box.height - (listBox.y + listBox.height);
          })
          .toBeLessThanOrEqual(1);
      }
    });
  }

  test('focus stays in the chat when "Go to newest" goes away after Enter', async ({ page }) => {
    await installFakeSocketIo(page, { messages: messages(30) });
    await installMockApi(page);
    await loginAndEnterRoom(page);
    await expect(page.getByText('Init message 30', { exact: true })).toBeInViewport();

    await chatList(page).evaluate((el) => {
      el.scrollTop = 200;
    });
    const newest = page.getByRole('button', { name: 'Go to newest' });
    await newest.focus();
    await page.keyboard.press('Enter');

    await expect(newest).toHaveCount(0);
    expect(
      await page.evaluate(() => Boolean(document.activeElement?.closest('aside'))),
    ).toBe(true);
  });

  test('focus stays in the question when its "Load older messages" goes away', async ({ page }) => {
    const question: Question = {
      id: 'q-1',
      body: 'How does Dijkstra work?',
      isAnonymous: false,
      author: { userId: fixtureOtherUser.id, displayName: 'Maya Chen', avatarUrl: '' },
      createdAt: new Date(T0).toISOString(),
      voteCount: 1,
      answerCount: 1,
      acceptedAnswer: null,
    };
    const answer = {
      ...messages(1)[0],
      id: 'ans-old-1',
      questionId: 'q-1',
      body: 'Use a min-heap.',
      createdAt: new Date(T0).toISOString(),
    };
    await installFakeSocketIo(page, { messages: messages(50), questions: [question] });
    await installMockApi(page, { getMessagesStore: () => [answer, ...messages(50)] });
    await loginAndEnterRoom(page);

    await page.getByRole('tab', { name: /Questions/i }).click();
    const section = page.getByRole('region', { name: 'Questions' });
    await section.getByRole('button', { name: /1 answer/i }).click();
    const load = section.getByRole('button', { name: 'Load older messages' });
    await load.focus();
    await page.keyboard.press('Enter');

    await expect(section.getByText('Use a min-heap.')).toBeVisible();
    await expect(load).toHaveCount(0);
    expect(
      await section.evaluate((el) => el.contains(document.activeElement)),
    ).toBe(true);
  });
});
