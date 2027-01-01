import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { joinFromLobby, leaveRoomButton, roomViews } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { fixtureOtherUser } from '../tests/helpers/fixtures';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const SCREENSHOT_DIR = path.resolve(process.cwd(), '..', 'artifacts', 'screenshots', '027b');

test.describe('Spec 027b: Long drop, reliable repeat, and history pagination', () => {
  test('20 messages, lost ack + drop, 400 arrive, restore -> <=5 pages, 300 msgs, missed text, same clientMessageId twice, load rest by keyboard & scroll, 375px axe/overflow/screenshots', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

    const T0 = Date.parse('2026-12-20T10:00:00.000Z');
    const initial20 = Array.from({ length: 20 }, (_, i) => ({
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

    const socket = await installFakeSocketIo(page, { messages: initial20 });
    await installMockApi(page, {
      getMessagesStore: () => socket.getMessages(),
      initialJoinMessages: initial20,
    });

    let pageRequestCount = 0;
    page.on('request', (req) => {
      if (req.method() === 'GET' && req.url().includes('/api/rooms/room-1/messages')) {
        pageRequestCount += 1;
      }
    });

    await page.goto('/login');
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await expect(page.getByText('Explore the Network')).toBeVisible();

    await page.getByRole('button', { name: /Study Room/i }).first().click();
    await expect(page.getByText('Open study rooms')).toBeVisible();
    await joinFromLobby(page);
    await expect(leaveRoomButton(page)).toBeVisible();

    await roomViews(page).getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(page.locator('#room-chat-input')).toBeVisible();
    await expect(page.getByText('Init message 20', { exact: true })).toBeVisible();

    // Send one message whose ack is lost (saved on server, no ack), then drop at once
    socket.setChatAckMode('hold-and-save');
    await page.locator('#room-chat-input').fill('My reliable message');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText('Sending...')).toBeVisible();

    socket.drop();
    await expect(page.getByRole('status')).toHaveText('Connection lost. Reconnecting...');

    // 400 more messages arrive while offline
    socket.addMessages(400, 'Away message');

    // Restore
    socket.setChatAckMode('normal');
    socket.restore();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByRole('status')).toContainText('You are back in the room.', { timeout: 5_000 });

    // Wait for missed banner & settled repeat
    const chatList = page.locator('aside:has-text("Live Chat") .overflow-y-auto');
    await expect(
      chatList.getByText('You missed more messages. Load older messages to see them.'),
    ).toBeVisible({ timeout: 5_000 });
    await expect(page.getByText('Sending...')).toHaveCount(0);
    await expect(page.getByText('Not sent')).toHaveCount(0);

    // At most 5 page requests, 300 messages rendered, same clientMessageId sent twice on wire
    expect(pageRequestCount).toBeLessThanOrEqual(5);
    await expect(chatList.locator('[data-message-id]')).toHaveCount(300);

    const sentPayloads = socket.getSentChatPayloads();
    expect(sentPayloads).toHaveLength(2);
    expect(sentPayloads[0].clientMessageId).toBeTruthy();
    expect(sentPayloads[0].clientMessageId).toBe(sentPayloads[1].clientMessageId);

    // 375px overflow, axe, and missed.png
    const missedOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(missedOverflow.scrollWidth).toBeLessThanOrEqual(missedOverflow.innerWidth);
    const missedAxe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).exclude('video').analyze();
    expect(missedAxe.violations).toEqual([]);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'missed.png'), fullPage: false });

    // Scroll to top, check first visible message position stability (<=2px) while loading by keyboard
    await chatList.evaluate((el) => {
      el.scrollTop = 120;
    });
    const loadBtn = page.getByRole('button', { name: 'Load older messages' });
    const beforeAnchor = await chatList.evaluate((list) => {
      const listTop = list.getBoundingClientRect().top;
      const items = Array.from(list.querySelectorAll<HTMLElement>('[data-message-id]'));
      const firstVis = items.find((el) => el.getBoundingClientRect().bottom > listTop);
      return firstVis
        ? { id: firstVis.dataset.messageId!, offset: firstVis.getBoundingClientRect().top - listTop }
        : null;
    });
    expect(beforeAnchor).not.toBeNull();

    // A plain focus() scrolls the button into view, which moves the list before anything loads.
    await loadBtn.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
    await page.keyboard.press('Enter');
    await expect(chatList.locator('[data-message-id]')).toHaveCount(350);

    const afterOffset = await chatList.evaluate((list, anchorId) => {
      const listTop = list.getBoundingClientRect().top;
      const el = list.querySelector<HTMLElement>(`[data-message-id="${anchorId}"]`);
      return el ? el.getBoundingClientRect().top - listTop : null;
    }, beforeAnchor!.id);
    expect(afterOffset).not.toBeNull();
    expect(Math.abs(afterOffset! - beforeAnchor!.offset)).toBeLessThanOrEqual(2);

    // Load the rest by scrolling to top until start text appears
    for (let i = 0; i < 6; i++) {
      const hasStart = await chatList.getByText('This is the start of the chat.').isVisible();
      if (hasStart) break;
      await chatList.evaluate((el) => {
        el.scrollTop = 10;
        el.dispatchEvent(new Event('scroll'));
      });
      await page.waitForTimeout(150);
    }

    await expect(chatList.getByText('This is the start of the chat.')).toBeVisible();
    await expect(
      chatList.getByText('You missed more messages. Load older messages to see them.'),
    ).toHaveCount(0);

    // Total messages: 20 initial + 1 reliable + 400 away = 421, every message once, in order
    const allIds = await chatList.locator('[data-message-id]').evaluateAll((els) =>
      els.map((el) => (el as HTMLElement).dataset.messageId),
    );
    expect(allIds).toHaveLength(421);
    expect(new Set(allIds).size).toBe(421);
    expect(allIds[0]).toBe('msg-init-1');
    expect(allIds[20]).toBe('msg-e2e-1');
    expect(allIds).toEqual(socket.getMessages().map((m) => m.id));
    await expect(page.getByText('My reliable message')).toHaveCount(1);

    // 375px overflow, axe, and start.png
    const startOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(startOverflow.scrollWidth).toBeLessThanOrEqual(startOverflow.innerWidth);
    const startAxe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).exclude('video').analyze();
    expect(startAxe.violations).toEqual([]);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'start.png'), fullPage: false });
  });
});
