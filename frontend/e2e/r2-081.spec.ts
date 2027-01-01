import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { joinFromLobby, leaveRoomButton, roomMoreButton } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { E2E_ORIGIN } from './helpers/origin';
import {
  fixtureJoinResponse,
  fixtureLobby,
  fixturePublicRoom,
  fixtureUser,
} from '../tests/helpers/fixtures';

const LONG_TITLE =
  'Live Wave 3 Distributed Systems & Graph Algorithms Deep Dive Study Room';
const LONG_TOPIC =
  'Distributed Consensus, Raft State Machines, and Cycle Detection in Directed Graphs';

async function installLongRoomOverrides(page: Page) {
  const longRoom = {
    ...fixturePublicRoom,
    title: LONG_TITLE,
    topic: LONG_TOPIC,
  };

  const json = (route: Parameters<Parameters<Page['route']>[1]>[0], body: unknown) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': E2E_ORIGIN,
        'access-control-allow-credentials': 'true',
      },
      body: JSON.stringify(body),
    });

  await page.route('http://127.0.0.1:4999/api/rooms', async (route) => {
    if (route.request().method().toUpperCase() === 'GET') {
      return json(route, { ...fixtureLobby, publicRooms: [longRoom] });
    }
    return route.fallback();
  });

  await page.route('http://127.0.0.1:4999/api/rooms/room-1/join', async (route) => {
    if (route.request().method().toUpperCase() === 'POST') {
      return json(route, { ...fixtureJoinResponse, room: longRoom });
    }
    return route.fallback();
  });
}

async function assertClean(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, `${label}: horizontal overflow ${overflow}px`).toBeLessThanOrEqual(1);

  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .exclude('video')
    .analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`),
    `${label}: axe violations`,
  ).toEqual([]);
}

async function loginAndEnterLongRoom(page: Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();

  await page.goto('/rooms');
  await expect(page.getByText(LONG_TITLE)).toBeVisible();
  await joinFromLobby(page);
  await expect(leaveRoomButton(page)).toBeVisible();
}

const roomHeader = (page: Page) =>
  page.locator('header').filter({ has: page.getByRole('heading', { name: LONG_TITLE, exact: true }) });

async function assertPhoneMetadataLayout(
  page: Page,
  expectedWatcherText: string | null,
  label: string,
) {
  const moreBtn = roomMoreButton(page);
  const leaveBtn = leaveRoomButton(page);
  await expect(moreBtn).toBeVisible();
  await expect(leaveBtn).toBeVisible();

  const moreBox = await moreBtn.boundingBox();
  const leaveBox = await leaveBtn.boundingBox();
  expect(moreBox, `${label}: More box`).not.toBeNull();
  expect(leaveBox, `${label}: leave box`).not.toBeNull();

  // 44px touch targets on separate rows
  expect(moreBox!.width).toBeGreaterThanOrEqual(44);
  expect(moreBox!.height).toBeGreaterThanOrEqual(44);
  expect(leaveBox!.width).toBeGreaterThanOrEqual(44);
  expect(leaveBox!.height).toBeGreaterThanOrEqual(44);
  expect(leaveBox!.y + leaveBox!.height, `${label}: Leave must clear the More row`)
    .toBeLessThanOrEqual(moreBox!.y);

  // Full topic remains visible and accessible via title attribute
  const topicEl = page.getByText(LONG_TOPIC, { exact: true });
  await expect(topicEl).toBeVisible();
  await expect(topicEl).toHaveAttribute('title', LONG_TOPIC);
  const topicBox = await topicEl.boundingBox();
  expect(topicBox, `${label}: topic box`).not.toBeNull();
  expect(topicBox!.width).toBeGreaterThan(40);
  expect(moreBox!.x - (topicBox!.x + topicBox!.width)).toBeGreaterThanOrEqual(7.5);

  if (expectedWatcherText) {
    const watcherEl = roomHeader(page).getByText(expectedWatcherText, { exact: true });
    await expect(watcherEl).toBeVisible();
    const watcherBox = await watcherEl.boundingBox();
    expect(watcherBox, `${label}: watcher box`).not.toBeNull();

    // Must preserve >= 8px separation from More and Leave
    expect(
      moreBox!.x - (watcherBox!.x + watcherBox!.width),
      `${label}: watcher-to-More gap`,
    ).toBeGreaterThanOrEqual(7.5);
    expect(
      leaveBox!.x - (watcherBox!.x + watcherBox!.width),
      `${label}: watcher-to-leave gap`,
    ).toBeGreaterThanOrEqual(7.5);

    // Full watcher text must not be clipped horizontally
    const clipped = await watcherEl.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    expect(clipped, `${label}: watcher text clipped`).toBe(false);

    // No visible orphan separator dot on phone
    const visibleDot = await watcherEl.evaluate((el) => {
      const parent = el.parentElement;
      if (!parent) return false;
      for (const child of Array.from(parent.children)) {
        const text = child.textContent?.trim() ?? '';
        if (text === '·' || text.endsWith('·')) {
          const style = window.getComputedStyle(child);
          if (style.display !== 'none' && style.visibility !== 'hidden') {
            return true;
          }
        }
      }
      return false;
    });
    expect(visibleDot, `${label}: orphan separator visible on phone`).toBe(false);
  }
}

test.describe('Spec 081: Responsive room header', () => {
  test('phone 375x812 and 320px viewer with long title/topic and 0/1/12 watchers keeps full watcher count, >=8px gap, accessible topic, and no overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installMockApi(page);
    await installLongRoomOverrides(page);
    const socket = await installFakeSocketIo(page, {
      isLurker: true,
      controllerUserId: 'user-2',
      timer: {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + 50 * 60 * 1000,
        remainingMs: null,
      },
    });

    await loginAndEnterLongRoom(page);

    // Viewer privacy & permissions: Watching badge visible, no participant controls
    await expect(page.getByText('Watching', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Mic (?:on|off)$/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Cam (?:on|off)$/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Pause Pomodoro' })).toHaveCount(0);

    // 1 watcher at 375x812 (reproduces Wave 3 finding)
    socket.emit('room:viewers', { roomId: 'room-1', count: 1 });
    await assertPhoneMetadataLayout(page, '1 watching', '375 viewer 1 watcher');
    await assertClean(page, '375 viewer 1 watcher');

    // Many watchers at 375x812
    socket.emit('room:viewers', { roomId: 'room-1', count: 12 });
    await assertPhoneMetadataLayout(page, '12 watching', '375 viewer 12 watchers');
    await assertClean(page, '375 viewer 12 watchers');

    // Zero watchers at 375x812
    socket.emit('room:viewers', { roomId: 'room-1', count: 0 });
    await expect(roomHeader(page).getByText(/^\d+ watching$/)).toHaveCount(0);
    await assertPhoneMetadataLayout(page, null, '375 viewer 0 watchers');
    await assertClean(page, '375 viewer 0 watchers');

    // Resize to 320px narrow phone with 1 watcher and 12 watchers
    await page.setViewportSize({ width: 320, height: 667 });
    socket.emit('room:viewers', { roomId: 'room-1', count: 1 });
    await assertPhoneMetadataLayout(page, '1 watching', '320 viewer 1 watcher');
    await assertClean(page, '320 viewer 1 watcher');

    socket.emit('room:viewers', { roomId: 'room-1', count: 12 });
    await assertPhoneMetadataLayout(page, '12 watching', '320 viewer 12 watchers');
    await assertClean(page, '320 viewer 12 watchers');
  });

  test('desktop compact header, 072 timer regression, call controls, keyboard order, and resizing across 1440/1024/375', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    await installLongRoomOverrides(page);
    const socket = await installFakeSocketIo(page, {
      isLurker: false,
      controllerUserId: fixtureUser.id,
      timer: null,
    });

    await loginAndEnterLongRoom(page);
    socket.emit('room:viewers', { roomId: 'room-1', count: 5 });

    await expect(roomHeader(page).getByText('5 watching', { exact: true })).toBeVisible();
    await expect(page.getByText(LONG_TOPIC, { exact: true })).toHaveAttribute('title', LONG_TOPIC);

    // Desktop header stays compact <= 136px
    const getHeaderHeight = () =>
      page
        .getByRole('heading', { name: LONG_TITLE })
        .evaluate((el) => el.closest('.shrink-0.bg-surface-1')?.getBoundingClientRect().height ?? 0);

    expect(await getHeaderHeight()).toBeLessThanOrEqual(136);
    await assertClean(page, '1440 host 5 watchers');

    // 072 timer regression: keyboard open, 50m focus start, pause, resume, cancel
    const startTimerBtn = page.getByRole('button', { name: 'Start Pomodoro' });
    await startTimerBtn.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menu')).toBeVisible();
    await page.getByRole('menuitem', { name: 'Study sprint (50m)' }).click();
    await expect(page.getByText(/50:00|49:59/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pause Pomodoro' })).toBeVisible();

    // Pause, resume, keep active for responsive resize checks
    await page.getByRole('button', { name: 'Pause Pomodoro' }).click();
    await expect(page.getByRole('button', { name: 'Resume Pomodoro' })).toBeVisible();
    await page.getByRole('button', { name: 'Resume Pomodoro' }).click();
    await expect(page.getByRole('button', { name: 'Pause Pomodoro' })).toBeVisible();

    // Resize to 1024x768: compact desktop header preserved
    await page.setViewportSize({ width: 1024, height: 768 });
    expect(await getHeaderHeight()).toBeLessThanOrEqual(136);
    await expect(roomHeader(page).getByText('5 watching', { exact: true })).toBeVisible();
    await assertClean(page, '1024 host 5 watchers active timer');

    // Resize to 375x812: mobile layout with call controls, timer controls, and >=8px gap
    await page.setViewportSize({ width: 375, height: 812 });
    await assertPhoneMetadataLayout(page, '5 watching', '375 host 5 watchers active timer');
    for (const btnName of [
      'Pause Pomodoro',
      'Cancel Pomodoro',
      /^Mic off$/,
      /^Cam off$/,
      /^More$/,
      /^Leave room$/i,
    ]) {
      const box = await page.getByRole('button', { name: btnName }).boundingBox();
      expect(box?.width ?? 0, `375 target width for ${String(btnName)}`).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0, `375 target height for ${String(btnName)}`).toBeGreaterThanOrEqual(44);
    }
    await roomMoreButton(page).click();
    const closeBox = await page.getByRole('menuitem', { name: 'Close room', exact: true }).boundingBox();
    expect(closeBox?.width ?? 0, '375 Close room target width').toBeGreaterThanOrEqual(44);
    expect(closeBox?.height ?? 0, '375 Close room target height').toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');
    await assertClean(page, '375 host 5 watchers active timer');

    // Resize back to 1440x900: compact header restored
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(await getHeaderHeight()).toBeLessThanOrEqual(136);
  });
});
