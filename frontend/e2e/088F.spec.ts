import { expect, test, type Locator, type Page } from '@playwright/test';
import { enterThroughPreview } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { installMockHallApi } from './helpers/mock-hall-api';
import { E2E_ORIGIN } from './helpers/origin';
import {
  fixtureJoinResponse,
  fixtureOtherUser,
  fixturePreview,
  fixturePublicRoom,
  fixtureUser,
} from '../tests/helpers/fixtures';

const room = { ...fixturePublicRoom, id: '11111111-1111-4111-8111-111111111111' };
const sessionId = '22222222-2222-4222-8222-222222222222';
const api = 'http://127.0.0.1:4999/api';

const messages = Array.from({ length: 100 }, (_, i) => ({
  id: `msg-${i + 1}`,
  questionId: null,
  body: `Message ${i + 1}`,
  messageType: 'text',
  createdAt: new Date(Date.UTC(2026, 11, 20, 10, i)).toISOString(),
  senderUserId: fixtureOtherUser.id,
  senderName: fixtureOtherUser.displayName,
  senderAvatarUrl: fixtureOtherUser.avatarUrl,
  reactions: [],
}));

async function setup(page: Page) {
  await installMockApi(page);
  await installMockHallApi(page, { tables: [{ roomId: room.id, anchorId: 'L1', seats: [] }] });
  const socket = await installFakeSocketIo(page, {
    sessionId,
    messages,
    seating: {
      roomId: room.id,
      sessionId,
      seatRevision: 1,
      seats: [{
        userId: fixtureUser.id, seatId: 's01', connected: true,
        look: {
          catalogVersion: 1, revision: 1, appearance: {
            skin: 3, face: 'A', body: 'Regular', hair: 'Bob', hairColor: 'hair_chest', top: 'Sweater',
            topColor: 'rust', bottom: 'Trousers', bottomColor: 'charcoal', acc: [],
            shoes: 'shoe_green', packColor: 'pack', hatColor: 'beanie',
          },
        },
      }],
    },
    phase: 'DISCUSSION',
    controllerUserId: fixtureUser.id,
    timer: {
      roomId: room.id, cycleType: 'short_break', status: 'running',
      endsAt: Date.now() + 1_500_000, remainingMs: 1_500_000,
    },
  });
  const reply = (json: unknown) => ({
    json,
    headers: { 'access-control-allow-origin': E2E_ORIGIN, 'access-control-allow-credentials': 'true' },
  });
  await page.route(`${api}/auth/refresh`, (route) =>
    route.fulfill(reply({ ok: true, accessToken: 'e2e-088f', user: fixtureUser })));
  await page.route(`${api}/auth/me`, (route) =>
    route.fulfill(reply({ ok: true, user: fixtureUser })));
  for (const key of [room.id, room.slug]) {
    await page.route(`${api}/rooms/${key}/preview`, (route) =>
      route.fulfill(reply(fixturePreview({ roomId: room.id, preview: { previewEnabled: true } }))));
  }
  await page.route(`${api}/rooms/${room.id}/join`, (route) =>
    route.fulfill(reply({ ...fixtureJoinResponse, room, sessionId, messages })));
  return socket;
}

async function enter(page: Page) {
  await page.goto(`/rooms/${room.slug}`);
  await enterThroughPreview(page);
  await expect(page.getByRole('button', { name: 'Leave room' })).toBeVisible();
}

const stage = (page: Page) => page.getByRole('img', { name: 'Your table in 3D' });
const study = (page: Page) => page.getByRole('region', { name: 'Room video and insights' });

function hitsCenter(button: Locator) {
  return button.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
}

for (const [width, height] of [[320, 667], [375, 812]]) {
  test(`phone study controls can be scrolled clear of the bars in 2D and 3D at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await setup(page);
    await enter(page);
    for (const view of ['2D', '3D']) {
      if (view === '3D') {
        await page.getByRole('button', { name: 'Switch to 3D view' }).click();
        await expect(stage(page)).toHaveAttribute('data-phase', 'ready', { timeout: 20_000 });
      } else {
        for (const name of ['Pause Pomodoro', 'Cancel Pomodoro']) {
          await expect.poll(() => hitsCenter(study(page).getByRole('button', { name }))).toBe(true);
        }
      }
      const buttons = study(page).getByRole('button');
      for (const button of await buttons.all()) {
        await button.scrollIntoViewIfNeeded();
        await expect.poll(() => hitsCenter(button)).toBe(true);
      }
    }
  });
}

test('phone chat opens at the newest message and keeps the reader on older messages', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const socket = await setup(page);
  await enter(page);
  const nav = page.getByRole('navigation', { name: 'Study room views' });
  await nav.getByRole('button', { name: 'Chat', exact: true }).click();
  await expect(page.getByText('Message 100', { exact: true })).toBeInViewport();

  const older = page.getByText('Message 55', { exact: true });
  await older.scrollIntoViewIfNeeded();
  await expect(older).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Go to newest' })).toBeVisible();

  socket.emit('chat:new', {
    ...messages[99], id: 'msg-101', body: 'Message 101', createdAt: '2026-12-20T12:00:00.000Z',
    roomId: room.id, sessionId, clientMessageId: null,
  });
  await expect(page.getByText('Message 101', { exact: true })).toBeAttached();
  await expect(older).toBeInViewport();
  await expect(page.getByText('Message 101', { exact: true })).not.toBeInViewport();
});

test('2D Explore requests no scene and a failed seated chunk returns to 2D', async ({ page }) => {
  await setup(page);
  const scenes: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (/HallScene|SeatedStage|sceneRuntime|\/deps\/three|^\/hall\//.test(path)) scenes.push(path);
  });
  await page.goto('/explore');
  await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();
  expect(scenes).toEqual([]);

  let releaseChunk!: () => void;
  const waitForRelease = new Promise<void>((resolve) => { releaseChunk = resolve; });
  await page.route('**/SeatedStage.tsx*', async (route) => {
    await waitForRelease;
    await route.abort();
  });
  try {
    await enter(page);
    await page.getByRole('button', { name: 'Switch to 3D view' }).click();
    await expect(page.getByText('Setting the table…')).toBeVisible();
  } finally {
    releaseChunk();
  }
  await expect(page.getByText(/Couldn't load the 3D view/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Leave room' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Switch to 3D view' })).toBeVisible();
});

test('a phase button changes colour while pressed', async ({ page }) => {
  await setup(page);
  await enter(page);
  const problem = page.getByRole('button', { name: 'Problem', exact: true });
  await problem.hover();
  await expect.poll(() => problem.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((animation) => animation.finished));
    return el.matches(':hover');
  })).toBe(true);
  const hovered = await problem.evaluate((el) => getComputedStyle(el).backgroundColor);
  await page.mouse.down();
  try {
    await expect.poll(() => problem.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(hovered);
  } finally {
    await page.mouse.move(1, 1);
    await page.mouse.up();
  }
});

test('phone headers show one truncated room topic below the title', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await enter(page);
  for (const [width, height] of [[375, 812], [320, 667]]) {
    await page.setViewportSize({ width, height });
    const heading = page.getByRole('heading', { name: room.title });
    const topic = page.locator('header').filter({ has: heading }).getByText(room.topic!, { exact: true });
    await expect(topic).toHaveAttribute('title', room.topic!);
    await expect(topic).toHaveCSS('white-space', 'nowrap');
    await expect(topic).toHaveCSS('text-overflow', 'ellipsis');
    expect((await topic.boundingBox())!.y).toBeGreaterThan((await heading.boundingBox())!.y);
  }
});

for (const [width, height] of [[375, 812], [320, 568]]) {
  test(`phone 3D keeps the scene first with the tiles under it at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await setup(page);
    await enter(page);
    await page.getByRole('button', { name: 'Switch to 3D view' }).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'ready', { timeout: 20_000 });
    const canvas = stage(page).locator('canvas');
    await canvas.evaluate((el) => { el.dataset.kept = 'yes'; });

    const box = async (locator: Locator) => (await locator.boundingBox())!;
    const area = await box(study(page));
    const scene = await box(stage(page));
    const bottom = area.y + area.height;
    expect(Math.abs(scene.y - area.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(scene.height - Math.max(Math.min(192, area.height * 0.8), area.height * 0.6))).toBeLessThanOrEqual(2);
    const tile = study(page).getByText('You', { exact: true });
    const pause = study(page).getByRole('button', { name: 'Pause Pomodoro' });
    if (width === 375) {
      for (const shown of [tile, study(page).getByRole('button', { name: 'More people' }),
        study(page).getByRole('button', { name: 'Deep focus' })]) {
        const at = await box(shown);
        expect(at.y).toBeGreaterThanOrEqual(scene.y + scene.height);
        expect(at.y + at.height).toBeLessThanOrEqual(bottom);
      }
    } else {
      // The tile's frame begins right under the scene; its lower part may need a scroll.
      expect(bottom - (scene.y + scene.height)).toBeGreaterThanOrEqual(8);
    }
    expect((await box(pause)).y).toBeGreaterThan((await box(tile)).y);

    await page.getByRole('button', { name: 'More', exact: true }).first().click();
    await page.getByRole('menuitem', { name: 'Goals and timer' }).click();
    await expect.poll(() => hitsCenter(pause)).toBe(true);
    await expect(page.getByRole('button', { name: 'Leave room' })).toBeInViewport();

    const nav = page.getByRole('navigation', { name: 'Study room views' });
    await nav.getByRole('button', { name: 'Chat', exact: true }).click();
    await nav.getByRole('button', { name: 'Video', exact: true }).click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.setViewportSize({ width, height });
    await expect(canvas).toHaveAttribute('data-kept', 'yes');

    await page.getByRole('button', { name: 'Switch to 2D view' }).click();
    expect((await box(pause)).y).toBeLessThan((await box(tile)).y);
  });
}
