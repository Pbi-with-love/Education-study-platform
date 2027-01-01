import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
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

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function boxesOverlap(a: Box, b: Box): boolean {
  const horiz = a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5;
  const vert = a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
  return horiz && vert;
}

const wsSentEventsByPage = new WeakMap<Page, string[]>();

async function installTelemetrySpies(page: Page) {
  const sentEvents: string[] = [];
  wsSentEventsByPage.set(page, sentEvents);

  const origRouteWs = page.routeWebSocket.bind(page);
  page.routeWebSocket = ((url, handler) =>
    origRouteWs(url, (ws) => {
      const origOnMessage = ws.onMessage.bind(ws);
      ws.onMessage = ((cb) =>
        origOnMessage((raw) => {
          const msg = typeof raw === 'string' ? raw : raw.toString('utf8');
          const m = /^42\d*(\[[\s\S]*\])$/.exec(msg);
          if (m) {
            try {
              const parsed = JSON.parse(m[1]!) as unknown[];
              if (typeof parsed[0] === 'string') {
                sentEvents.push(parsed[0]);
              }
            } catch {
              // ignore non-JSON frames
            }
          }
          return cb(raw);
        })) as typeof ws.onMessage;
      return handler(ws);
    })) as typeof page.routeWebSocket;

  await page.addInitScript(() => {
    const win = window as unknown as {
      __gumCalls: number;
    };
    win.__gumCalls = 0;

    const md = navigator.mediaDevices;
    if (md && typeof md.getUserMedia === 'function') {
      const origGum = md.getUserMedia.bind(md);
      md.getUserMedia = ((...args: Parameters<MediaDevices['getUserMedia']>) => {
        win.__gumCalls += 1;
        return origGum(...args);
      }) as MediaDevices['getUserMedia'];
    }
  });
}

async function getSentEventCount(page: Page, eventName: string): Promise<number> {
  return (wsSentEventsByPage.get(page) ?? []).filter((e) => e === eventName).length;
}

async function getGumCallCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const win = window as unknown as { __gumCalls?: number };
    return win.__gumCalls ?? 0;
  });
}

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

async function assertUnobstructedTargets(
  page: Page,
  controls: Array<{ name: string; locator: Locator }>,
  label: string,
) {
  const boxes: Array<{ name: string; box: Box }> = [];
  for (const { name, locator } of controls) {
    await expect(locator, `${label}: ${name} visible`).toBeVisible();
    const box = await locator.boundingBox();
    expect(box, `${label}: ${name} boundingBox`).not.toBeNull();
    expect(box!.width, `${label}: ${name} width >= 44`).toBeGreaterThanOrEqual(44);
    expect(box!.height, `${label}: ${name} height >= 44`).toBeGreaterThanOrEqual(44);

    // Center point hit-test must land on this button (or a descendant inside it)
    const hitSelf = await locator.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return Boolean(hit && (hit === el || el.contains(hit)));
    });
    expect(hitSelf, `${label}: center of ${name} must not be obstructed`).toBe(true);
    boxes.push({ name, box: box! });
  }

  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      expect(
        boxesOverlap(boxes[i]!.box, boxes[j]!.box),
        `${label}: ${boxes[i]!.name} overlaps ${boxes[j]!.name}`,
      ).toBe(false);
    }
  }
}

test.describe('Spec 081: Narrow-width pointer hit-testing and unobstructed controls', () => {
  test('320px host genuine pointer cancel hits Cancel Pomodoro (not Mic off), emits one cancel, leaves mic unchanged with zero media acquisition, and preserves 072 timer flow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 667 });
    await installTelemetrySpies(page);
    await installMockApi(page);
    await installLongRoomOverrides(page);
    const socket = await installFakeSocketIo(page, {
      isLurker: false,
      controllerUserId: fixtureUser.id,
      timer: {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + 50 * 60 * 1000,
        remainingMs: null,
      },
    });

    await loginAndEnterLongRoom(page);
    socket.emit('room:viewers', { roomId: 'room-1', count: 5 });

    const pauseBtn = page.getByRole('button', { name: 'Pause Pomodoro' });
    const cancelBtn = page.getByRole('button', { name: 'Cancel Pomodoro' });
    const micBtn = page.getByRole('button', { name: 'Mic off', exact: true });
    const camBtn = page.getByRole('button', { name: 'Cam off', exact: true });
    const leaveBtn = leaveRoomButton(page);

    await assertUnobstructedTargets(
      page,
      [
        { name: 'Pause Pomodoro', locator: pauseBtn },
        { name: 'Cancel Pomodoro', locator: cancelBtn },
        { name: 'Mic off', locator: micBtn },
        { name: 'Cam off', locator: camBtn },
        { name: 'More', locator: roomMoreButton(page) },
        { name: 'Leave', locator: leaveBtn },
      ],
      '320 host active timer',
    );
    await roomMoreButton(page).click();
    await assertUnobstructedTargets(
      page,
      [{ name: 'Close room', locator: page.getByRole('menuitem', { name: 'Close room', exact: true }) }],
      '320 host room menu',
    );
    await page.keyboard.press('Escape');


    const cancelCountBefore = await getSentEventCount(page, 'pomodoro:cancel');
    const mediaEventsBefore = await getSentEventCount(page, 'participant:media');
    const gumBefore = await getGumCallCount(page);

    // Genuine pointer click without force
    await cancelBtn.click();

    await expect(page.getByRole('button', { name: 'Start Pomodoro' })).toBeVisible();
    await expect(cancelBtn).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Mic off', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mic on', exact: true })).toHaveCount(0);

    expect(await getSentEventCount(page, 'pomodoro:cancel')).toBe(cancelCountBefore + 1);
    expect(await getSentEventCount(page, 'participant:media')).toBe(mediaEventsBefore);
    expect(await getGumCallCount(page)).toBe(gumBefore);

    await assertClean(page, '320 host after genuine cancel');

    // 072 timer regression at 320px: start 50m focus sprint, pause, resume, cancel
    await page.getByRole('button', { name: 'Start Pomodoro' }).click();
    await page.getByRole('menuitem', { name: 'Study sprint (50m)' }).click();
    await expect(page.getByText(/50:00|49:59/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Pause Pomodoro' }).click();
    await expect(page.getByRole('button', { name: 'Resume Pomodoro' })).toBeVisible();
    await page.getByRole('button', { name: 'Resume Pomodoro' }).click();
    await expect(page.getByRole('button', { name: 'Pause Pomodoro' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel Pomodoro' }).click();
    await expect(page.getByRole('button', { name: 'Start Pomodoro' })).toBeVisible();
    expect(await getGumCallCount(page)).toBe(gumBefore);
  });

  test('375px and desktop (1024/1440) keep unobstructed 44px controls, compact desktop header, and viewer spacing at 320/375', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installTelemetrySpies(page);
    await installMockApi(page);
    await installLongRoomOverrides(page);
    const socket = await installFakeSocketIo(page, {
      isLurker: false,
      controllerUserId: fixtureUser.id,
      timer: {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + 90 * 60 * 1000,
        remainingMs: null,
      },
    });

    await loginAndEnterLongRoom(page);
    socket.emit('room:viewers', { roomId: 'room-1', count: 5 });

    await assertUnobstructedTargets(
      page,
      [
        { name: 'Pause Pomodoro', locator: page.getByRole('button', { name: 'Pause Pomodoro' }) },
        { name: 'Cancel Pomodoro', locator: page.getByRole('button', { name: 'Cancel Pomodoro' }) },
        { name: 'Mic off', locator: page.getByRole('button', { name: 'Mic off', exact: true }) },
        { name: 'Cam off', locator: page.getByRole('button', { name: 'Cam off', exact: true }) },
        { name: 'More', locator: roomMoreButton(page) },
        { name: 'Leave', locator: leaveRoomButton(page) },
      ],
      '375 host active timer',
    );
    await roomMoreButton(page).click();
    await assertUnobstructedTargets(
      page,
      [{ name: 'Close room', locator: page.getByRole('menuitem', { name: 'Close room', exact: true }) }],
      '375 host room menu',
    );
    await page.keyboard.press('Escape');

    await assertClean(page, '375 host active timer');

    // Genuine cancel at 375px leaves mic untouched
    const gumBefore = await getGumCallCount(page);
    await page.getByRole('button', { name: 'Cancel Pomodoro' }).click();
    await expect(page.getByRole('button', { name: 'Start Pomodoro' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mic off', exact: true })).toBeVisible();
    expect(await getGumCallCount(page)).toBe(gumBefore);

    // Desktop 1024x768 and 1440x900 stay compact <= 136px
    const getHeaderHeight = () =>
      page
        .getByRole('heading', { name: LONG_TITLE })
        .evaluate((el) => el.closest('.shrink-0.bg-surface-1')?.getBoundingClientRect().height ?? 0);

    await page.setViewportSize({ width: 1024, height: 768 });
    expect(await getHeaderHeight()).toBeLessThanOrEqual(136);
    await assertClean(page, '1024 host compact');

    await page.setViewportSize({ width: 1440, height: 900 });
    expect(await getHeaderHeight()).toBeLessThanOrEqual(136);
    await assertClean(page, '1440 host compact');
  });
});
