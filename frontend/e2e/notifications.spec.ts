import { E2E_ORIGIN } from './helpers/origin';
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { waitForFiniteAnimations } from './helpers/animations';
import { joinFromLobby } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { makeE2eNotification, sendNotificationNew } from './helpers/notifications';

const SHOTS_DIR = path.resolve(process.cwd(), '..', 'artifacts', 'screenshots', '040');
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function loginToExplore(page: Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
}

async function assertNoAxeViolations(page: Page) {
  await waitForFiniteAnimations(page);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(
    results.violations,
    results.violations
      .map((v) => `${v.id} (${v.impact}): ${v.help} -> ${v.nodes.map((n) => n.html).join(' | ')}`)
      .join('\n'),
  ).toEqual([]);
}

async function assertNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

test.describe('Spec 040: Notifications', () => {
  test('live mention, panel, navigation, settings, keyboard, axe, overflow and screenshots at 1440, 1024, and 375', async ({
    page,
  }) => {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    const socket = await installFakeSocketIo(page);

    await loginToExplore(page);
    await expect.poll(() => socket.getOpenCount('live')).toBe(1);

    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    // 1. Live mention -> bell updates + toast shows with Open
    const mention = makeE2eNotification({
      id: 'e2e-mention-1',
      type: 'mention',
      isRead: false,
    });
    sendNotificationNew(socket, mention, 1);

    const bell = page.getByRole('button', { name: 'Notifications, 1 unread' });
    await expect(bell).toBeVisible();
    await expect(page.getByText('Sam Rivera mentioned you in DSA Graph Sprint.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open' })).toBeVisible();

    await page.screenshot({
      path: path.join(SHOTS_DIR, 'toast-1440.png'),
      animations: 'disabled',
    });

    // Add a second notification (answer_accepted) and a third (gone place) so panel is rich
    const accepted = makeE2eNotification({
      id: 'e2e-accepted-1',
      type: 'answer_accepted',
      actor: null,
      isRead: false,
    });
    const gone = makeE2eNotification({
      id: 'e2e-gone-1',
      type: 'mention',
      room: null,
      group: null,
      isRead: true,
    });
    sendNotificationNew(socket, accepted, 2);
    sendNotificationNew(socket, gone, 2);

    // 2. Keyboard open bell -> Enter opens sheet
    const bellTwo = page.getByRole('button', { name: 'Notifications, 2 unread' });
    await bellTwo.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Notifications' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Sam Rivera mentioned you in DSA Graph Sprint.')).toBeVisible();
    await expect(dialog.getByText('Your answer was accepted in DSA Graph Sprint.')).toBeVisible();
    await expect(
      dialog.getByText('Sam Rivera mentioned you in a place you can no longer open.'),
    ).toBeVisible();
    await expect(dialog.getByText('New').first()).toBeVisible();

    // Axe & overflow & screenshots at 1440, 1024, 375 with panel open
    await assertNoAxeViolations(page);
    await assertNoHorizontalOverflow(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'panel-1440.png'),
      animations: 'disabled',
    });

    await page.setViewportSize({ width: 1024, height: 768 });
    await assertNoHorizontalOverflow(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'panel-1024.png'),
      animations: 'disabled',
    });

    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoAxeViolations(page);
    await assertNoHorizontalOverflow(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'panel-375.png'),
      animations: 'disabled',
    });

    // Escape closes panel and returns focus to bell at 375px
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    const bellClean = page.getByRole('button', { name: 'Notifications' });
    await expect(bellClean).toBeFocused();

    // Reopen by keyboard and navigate to room preview via row link
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('link', { name: /Sam Rivera mentioned you in DSA Graph Sprint\./ }).click();
    await expect(page).toHaveURL(/\/rooms\/dsa-graph-sprint/);
    await expect(dialog).toBeHidden();

    // 3. Open Notification settings from panel link and toggle a switch by keyboard
    await page.setViewportSize({ width: 1440, height: 900 });
    await bellClean.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('link', { name: 'Notification settings' }).click();
    await expect(page).toHaveURL(/\/settings#notifications/);

    const notifHeading = page.getByRole('heading', { name: 'Notifications' });
    await expect(notifHeading).toBeVisible();
    await expect(
      page.getByText(
        'Switched off means you do not get them at all, also not in the list. Nexus sends no email.',
      ),
    ).toBeVisible();

    const mentionSwitch = page.getByRole('switch', { name: 'Someone mentions me' });
    await expect(mentionSwitch).toHaveAttribute('aria-checked', 'true');
    await mentionSwitch.focus();
    await page.keyboard.press('Space');
    await expect(mentionSwitch).toHaveAttribute('aria-checked', 'false');

    await assertNoAxeViolations(page);
    await assertNoHorizontalOverflow(page);
    await notifHeading.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'settings-1440.png'),
      animations: 'disabled',
    });

    await page.setViewportSize({ width: 1024, height: 768 });
    await notifHeading.scrollIntoViewIfNeeded();
    await assertNoHorizontalOverflow(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'settings-1024.png'),
      animations: 'disabled',
    });

    await page.setViewportSize({ width: 375, height: 812 });
    await notifHeading.scrollIntoViewIfNeeded();
    await assertNoAxeViolations(page);
    await assertNoHorizontalOverflow(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'settings-375.png'),
      animations: 'disabled',
    });

    // Clicking "Open" in a live toast navigates to the destination
    await page.setViewportSize({ width: 1440, height: 900 });
    const toastMention = makeE2eNotification({
      id: 'e2e-toast-open',
      type: 'mention',
      isRead: false,
    });
    sendNotificationNew(socket, toastMention, 1);
    const openBtn = page.getByRole('button', { name: 'Open' });
    await expect(openBtn).toBeVisible();
    await openBtn.click();
    await expect(page).toHaveURL(/\/rooms\/dsa-graph-sprint/);

    expect(consoleErrors).toEqual([]);
  });

  test('opens notification panel inside an active Study Room without leaving it (1440 & 375), plus empty and failed states axe', async ({
    page,
  }) => {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    const socket = await installFakeSocketIo(page);

    await loginToExplore(page);
    await expect.poll(() => socket.getOpenCount('live')).toBe(1);

    // Check empty state axe first
    const bell = page.getByRole('button', { name: 'Notifications' });
    await bell.click();
    const dialog = page.getByRole('dialog', { name: 'Notifications' });
    await expect(
      dialog.getByText(
        'Nothing yet. You see it here when someone mentions you, answers you or invites you.',
      ),
    ).toBeVisible();
    await assertNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Enter Study Room via lobby
    await page.getByRole('button', { name: 'Study Room' }).first().click();
    await joinFromLobby(page);
    await expect(page.getByText('Live Chat')).toBeVisible();

    // Receive live notification while in room, open panel without leaving room
    const invited = makeE2eNotification({
      id: 'e2e-room-invite',
      type: 'group_invited',
      room: null,
      group: { id: 'group-1', name: 'Graph Crew', icon: 'book', color: 'teal' },
      isRead: false,
    });
    sendNotificationNew(socket, invited, 1);

    await page.getByRole('button', { name: 'Notifications, 1 unread' }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Sam Rivera invited you to Graph Crew.')).toBeVisible();
    await assertNoAxeViolations(page);
    await assertNoHorizontalOverflow(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'room-panel-1440.png'),
      animations: 'disabled',
    });

    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'room-panel-375.png'),
      animations: 'disabled',
    });

    // Close panel -> still in the room!
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/rooms\/dsa-graph-sprint/);
  });

  test('failed notifications load state passes axe and retry recovers', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    await installFakeSocketIo(page);

    let shouldFail = true;
    await page.route('http://127.0.0.1:4999/api/notifications*', async (route) => {
      if (route.request().method() === 'GET' && shouldFail) {
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          headers: {
            'access-control-allow-origin': E2E_ORIGIN,
            'access-control-allow-credentials': 'true',
          },
          body: JSON.stringify({ ok: false, code: 'INTERNAL', message: 'Failed' }),
        });
      }
      return route.fallback();
    });

    await loginToExplore(page);
    await page.getByRole('button', { name: 'Notifications' }).click();
    const dialog = page.getByRole('dialog', { name: 'Notifications' });
    await expect(dialog.getByText('Could not load this. Try again.')).toBeVisible();
    await assertNoAxeViolations(page);

    shouldFail = false;
    await dialog.getByRole('button', { name: 'Try again' }).click();
    await expect(
      dialog.getByText(
        'Nothing yet. You see it here when someone mentions you, answers you or invites you.',
      ),
    ).toBeVisible();
  });

  test('loading state in notification panel passes axe', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    await installFakeSocketIo(page);

    let releaseLoad!: () => void;
    const loadGate = new Promise<void>((resolve) => {
      releaseLoad = resolve;
    });
    await page.route('http://127.0.0.1:4999/api/notifications*', async (route) => {
      if (route.request().method() === 'GET') {
        await loadGate;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: {
            'access-control-allow-origin': E2E_ORIGIN,
            'access-control-allow-credentials': 'true',
          },
          body: JSON.stringify({ ok: true, notifications: [], hasMore: false, unread: 0 }),
        });
      }
      return route.fallback();
    });

    await loginToExplore(page);
    await page.getByRole('button', { name: 'Notifications' }).click();
    const dialog = page.getByRole('dialog', { name: 'Notifications' });
    await expect(dialog.getByLabel('Loading notifications')).toBeVisible();
    await assertNoAxeViolations(page);

    releaseLoad();
    await expect(
      dialog.getByText(
        'Nothing yet. You see it here when someone mentions you, answers you or invites you.',
      ),
    ).toBeVisible();
  });
});
