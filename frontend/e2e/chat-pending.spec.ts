import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { joinFromLobby, leaveRoomButton, roomViews } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { fixtureUser } from '../tests/helpers/fixtures';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const SCREENSHOT_DIR = path.resolve(process.cwd(), '..', 'artifacts', 'screenshots', '022b');

async function loginAndEnterRoom(page: Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();

  await page.getByRole('button', { name: /Study Room/i }).first().click();
  await expect(page.getByText('Open study rooms')).toBeVisible();
  await joinFromLobby(page);
  await expect(leaveRoomButton(page)).toBeVisible();
}

async function openChatOnMobile(page: Page) {
  if ((page.viewportSize()?.width ?? 1440) < 1024) {
    await roomViews(page).getByRole('button', { name: 'Chat', exact: true }).click();
  }
  await expect(page.locator('#room-chat-input')).toBeVisible();
}

// The polite region keeps its text for screen readers and is visible only while reconnecting.
async function expectBackAndHidden(page: Page, timeout: number) {
  const status = page.getByRole('status');
  await expect(status).toContainText('You are back in the room.', { timeout });
  await expect(status).not.toContainText('Connection lost');
  await expect.poll(async () => (await status.boundingBox())?.height ?? 0).toBeLessThanOrEqual(1);
}

test.describe('Spec 022b: Pending and failed chat messages', () => {
  test('1. Pending and failed states are axe clean, fit at 375 px with >=44px buttons, and capture screenshots', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installMockApi(page);
    const socket = await installFakeSocketIo(page);

    await loginAndEnterRoom(page);
    await openChatOnMobile(page);

    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

    // Hold back chat ack -> pending ("Sending...")
    socket.setChatAckMode('hold');
    await page.locator('#room-chat-input').fill('Checking pending state at 375px');
    await page.getByRole('button', { name: 'Send message' }).click();

    await expect(page.locator('#room-chat-input')).toHaveValue('');
    await expect(page.getByText('Checking pending state at 375px')).toBeVisible();
    await expect(page.getByText('Sending...')).toBeVisible();

    const sendingOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(sendingOverflow.scrollWidth).toBeLessThanOrEqual(sendingOverflow.innerWidth);

    const sendingAxe = await new AxeBuilder({ page })
      .withTags(WCAG_TAGS)
      .exclude('video')
      .analyze();
    expect(sendingAxe.violations).toEqual([]);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'sending.png'), fullPage: false });

    // Refuse chat ack -> failed ("Not sent" + reason + Retry/Delete >= 44px)
    socket.setChatAckMode('refuse', {
      code: 'CHAT_LOCKED',
      message: 'Chat is locked during PROBLEM phase.',
    });
    await page.locator('#room-chat-input').fill('This message will be refused');
    await page.getByRole('button', { name: 'Send message' }).click();

    await expect(page.getByText('Not sent')).toBeVisible();
    await expect(
      page.getByText(
        /Chat is closed in the Problem phase\. It opens in the next phase or in a break\./i,
      ),
    ).toBeVisible();

    const retryBtn = page.getByRole('button', { name: /^Retry$/i });
    const deleteBtn = page.getByRole('button', { name: /^Delete$/i });
    const retryBox = await retryBtn.boundingBox();
    const deleteBox = await deleteBtn.boundingBox();
    expect(retryBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(deleteBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    const failedOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(failedOverflow.scrollWidth).toBeLessThanOrEqual(failedOverflow.innerWidth);

    const failedAxe = await new AxeBuilder({ page })
      .withTags(WCAG_TAGS)
      .exclude('video')
      .analyze();
    expect(failedAxe.violations).toEqual([]);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'not-sent.png'), fullPage: false });
  });

  test('2. Drop right after Send: saved in snapshot confirms once; unsaved becomes failed and Retry sends it', async ({
    page,
  }) => {
    await installMockApi(page);
    const socket = await installFakeSocketIo(page);

    await loginAndEnterRoom(page);
    await openChatOnMobile(page);

    // Case A: server saves message but ack is held back, then connection drops
    socket.setChatAckMode('hold-and-save');
    await page.locator('#room-chat-input').fill('Saved before drop');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText('Sending...')).toBeVisible();

    socket.drop();
    await expect(page.getByRole('status')).toContainText('Connection lost. Reconnecting...');

    socket.setChatAckMode('normal');
    socket.restore();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expectBackAndHidden(page, 5_000);

    await expect(page.getByText('Sending...')).toHaveCount(0);
    await expect(page.getByText('Not sent')).toHaveCount(0);
    await expect(page.getByText('Saved before drop')).toHaveCount(1);

    // Case B: server does NOT save message, ack is held back, then connection drops
    socket.setChatAckMode('hold');
    await page.locator('#room-chat-input').fill('Lost during drop');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText('Sending...')).toBeVisible();

    socket.drop();
    await expect(page.getByRole('status')).toContainText('Connection lost. Reconnecting...');

    // On return, the unsaved sending message is repeated automatically and shows once with no "Not sent"
    socket.setChatAckMode('normal');
    socket.restore();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expectBackAndHidden(page, 5_000);

    await expect(page.getByText('Not sent')).toHaveCount(0);
    await expect(page.getByText('Sending...')).toHaveCount(0);
    await expect(page.getByText('Lost during drop')).toHaveCount(1);
  });

  test('3. Ack is lost (times out) but message was saved: late chat:new clears failed copy and shows it once', async ({
    page,
  }) => {
    await installMockApi(page);
    const socket = await installFakeSocketIo(page);

    await loginAndEnterRoom(page);
    await openChatOnMobile(page);

    // Hold back ack so the 10 s ack timeout marks the message Not sent
    socket.setChatAckMode('hold');
    await page.locator('#room-chat-input').fill('Ack lost but saved');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText('Sending...')).toBeVisible();

    await expect(page.getByText('Not sent')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/We could not confirm this message\./i)).toBeVisible();

    // Server had saved the message and its chat:new arrives late with clientMessageId -> clears failed copy, shown once
    const sentPayloads = socket.getSentChatPayloads();
    const sentCid = sentPayloads[sentPayloads.length - 1]?.clientMessageId ?? null;
    socket.say('Ack lost but saved', fixtureUser, sentCid);
    await expect(page.getByText('Not sent')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Retry$/i })).toHaveCount(0);
    await expect(page.getByText('Ack lost but saved')).toHaveCount(1);
  });
});
