import { E2E_ORIGIN } from './helpers/origin';
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { joinFromLobby, leaveRoomButton } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { fixtureUser } from '../tests/helpers/fixtures';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const SCREENSHOT_PATH = path.resolve(
  process.cwd(),
  '..',
  'artifacts',
  'screenshots',
  '022',
  'reconnecting.png',
);

const CORS_HEADERS = {
  'access-control-allow-origin': E2E_ORIGIN,
  'access-control-allow-credentials': 'true',
};

async function loginAndEnterRoom(page: import('@playwright/test').Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();

  await page.getByRole('button', { name: /Study Room/i }).first().click();
  await expect(page.getByText('Open study rooms')).toBeVisible();
  await joinFromLobby(page);
  await expect(leaveRoomButton(page)).toBeVisible();
  if ((page.viewportSize()?.width ?? 1440) >= 1024) {
    await expect(page.getByText('Welcome to the graph sprint!')).toBeVisible();
  }
}

// The polite region keeps its text for screen readers and is visible only while reconnecting.
async function expectBackAndHidden(page: Page, timeout: number) {
  const status = page.getByRole('status');
  await expect(status).toContainText('You are back in the room.', { timeout });
  await expect(status).not.toContainText('Connection lost');
  await expect.poll(async () => (await status.boundingBox())?.height ?? 0).toBeLessThanOrEqual(1);
}

test.describe('Spec 022: Room reconnect flows', () => {
  test('1. Drops for 5 s with 3 new server messages, recovers within 3 s with 1 HTTP join and refresh before 2nd room:join', async ({
    page,
  }) => {
    await installMockApi(page);
    const socket = await installFakeSocketIo(page);

    let httpJoinCount = 0;
    let refreshCount = 0;
    let apiOffline = false;

    await page.route('http://127.0.0.1:4999/api/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (apiOffline) {
        await route.abort('internetdisconnected');
        return;
      }
      if (req.method() === 'POST' && url.pathname === '/api/rooms/room-1/join') {
        httpJoinCount += 1;
      }
      if (req.method() === 'POST' && url.pathname === '/api/auth/refresh') {
        refreshCount += 1;
      }
      await route.fallback();
    });

    await loginAndEnterRoom(page);
    expect(httpJoinCount).toBe(1);
    const refreshBeforeDrop = refreshCount;

    // Send a message before drop
    await page.getByPlaceholder('Send a message...').fill('Message before drop');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText('Message before drop')).toBeVisible();

    // Drop network (sockets closed, new ones and API calls fail) for 5 s
    apiOffline = true;
    socket.drop();
    await expect(page.getByRole('status')).toContainText('Connection lost. Reconnecting...');

    // Server gets 3 new messages meanwhile
    socket.say('Missed message 1');
    socket.say('Missed message 2');
    socket.say('Missed message 3');

    await page.waitForTimeout(5_000);
    await expect(page.getByRole('status')).toContainText('Connection lost. Reconnecting...');

    // Restore network
    const restoreAt = Date.now();
    apiOffline = false;
    socket.restore();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    // Within 3 s: strip is empty and all messages appear once each in order
    await expectBackAndHidden(page, 3_000);
    expect(Date.now() - restoreAt).toBeLessThan(3_000);

    for (const text of [
      'Welcome to the graph sprint!',
      'Message before drop',
      'Missed message 1',
      'Missed message 2',
      'Missed message 3',
    ]) {
      await expect(page.getByText(text)).toHaveCount(1);
    }

    // Verify order in chat
    const bodies = await page
      .getByRole('complementary')
      .filter({ has: page.getByText('Live Chat', { exact: true }) })
      .evaluate((aside) => aside.textContent || '');
    const i0 = bodies.indexOf('Welcome to the graph sprint!');
    const i1 = bodies.indexOf('Message before drop');
    const i2 = bodies.indexOf('Missed message 1');
    const i3 = bodies.indexOf('Missed message 2');
    const i4 = bodies.indexOf('Missed message 3');
    expect(i0).toBeGreaterThanOrEqual(0);
    expect(i1).toBeGreaterThan(i0);
    expect(i2).toBeGreaterThan(i1);
    expect(i3).toBeGreaterThan(i2);
    expect(i4).toBeGreaterThan(i3);

    // One HTTP join in total, and a refresh before the second room:join
    expect(httpJoinCount).toBe(1);
    expect(refreshCount).toBeGreaterThan(refreshBeforeDrop);
    expect(socket.getJoinCount()).toBe(2);
  });

  test('2. While dropped: axe clean, no overflow at 375 px, screenshot saved', async ({ page }) => {
    await installMockApi(page);
    const socket = await installFakeSocketIo(page);

    await page.setViewportSize({ width: 375, height: 812 });
    await loginAndEnterRoom(page);

    // Fail refresh with 500 so reconnect stays in reconnecting state cleanly
    await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: false, code: 'INTERNAL', message: 'Temporary error' }),
      }),
    );

    socket.drop();
    await expect(page.getByRole('status')).toContainText('Connection lost. Reconnecting...');

    const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(axe.violations).toEqual([]);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    fs.mkdirSync(path.dirname(SCREENSHOT_PATH), { recursive: true });
    await page.screenshot({ path: SCREENSHOT_PATH });
    expect(fs.existsSync(SCREENSHOT_PATH)).toBe(true);
  });

  test('2b. At 375x812 with a two-line title, running timer, and host view, the open pane is >= 420 px', async ({
    page,
  }) => {
    await installMockApi(page);
    await installFakeSocketIo(page, {
      phase: 'DISCUSSION',
      timer: {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + 20 * 60 * 1000,
        remainingMs: null,
      },
    });

    const twoLineTitle = 'Distributed Consensus and Graph Algorithms Practice Session';
    await page.route('http://127.0.0.1:4999/api/rooms/room-1/join', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          room: {
            id: 'room-1',
            title: twoLineTitle,
            slug: 'dsa-graph-sprint',
            description: 'Focused graph algorithms practice with live discussion.',
            roomType: 'focus',
            difficultyLevel: 'intermediate',
            visibility: 'public',
            maxCapacity: 10,
            status: 'active',
            hostUserId: fixtureUser.id,
            hostName: fixtureUser.displayName,
            topic: 'Algorithms',
            participantCount: 0,
            coverImageUrl: null,
            activeSessionId: 'session-1',
            createdAt: '2026-12-20T10:00:00.000Z',
          },
          sessionId: 'session-1',
          unlockedAchievement: null,
          messages: [],
        }),
      });
    });

    await page.setViewportSize({ width: 375, height: 812 });
    await loginAndEnterRoom(page);

    const titleBox = await page.getByRole('heading', { name: twoLineTitle }).boundingBox();
    expect(titleBox, 'Two-line title heading must be visible').toBeTruthy();
    expect(titleBox!.height, 'Title must wrap to two lines at 375 px').toBeGreaterThanOrEqual(40);

    const videoPane = page.locator('section[aria-label="Room video and insights"]');
    const paneBox = await videoPane.boundingBox();
    expect(paneBox, 'Open video pane must be visible').toBeTruthy();
    expect(
      paneBox!.height,
      `At 375x812 with 2-line title + running timer, pane height=${paneBox!.height} must be >= 420`,
    ).toBeGreaterThanOrEqual(420);
  });

  for (const statusCase of [
    {
      status: 401,
      body: { ok: false, code: 'UNAUTHENTICATED', message: 'Refresh session is no longer valid.' },
      expectedText: 'Your session has ended. Please log in again.',
    },
    {
      status: 403,
      body: { ok: false, code: 'FORBIDDEN_TEST', message: 'Account suspended by admin.' },
      expectedText: 'Account suspended by admin.',
    },
  ]) {
    test(`3. Dropped then refresh answers ${statusCase.status}: redirects to /login with no request or socket in next 3 s`, async ({
      page,
    }) => {
      await installMockApi(page);
      const socket = await installFakeSocketIo(page);

      await loginAndEnterRoom(page);

      let refreshCallsAfterDrop = 0;
      await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) => {
        refreshCallsAfterDrop += 1;
        return route.fulfill({
          status: statusCase.status,
          contentType: 'application/json',
          headers: CORS_HEADERS,
          body: JSON.stringify(statusCase.body),
        });
      });

      const connectionsBeforeDrop = socket.getConnectionCount();
      socket.drop();

      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByText(statusCase.expectedText)).toBeVisible();

      const refreshAfterRedirect = refreshCallsAfterDrop;
      const connectionsAfterRedirect = socket.getConnectionCount();

      await page.waitForTimeout(3_000);
      expect(refreshCallsAfterDrop).toBe(refreshAfterRedirect);
      expect(socket.getConnectionCount()).toBe(connectionsAfterRedirect);
      expect(connectionsAfterRedirect).toBe(connectionsBeforeDrop);
      void fixtureUser;
    });
  }
});
