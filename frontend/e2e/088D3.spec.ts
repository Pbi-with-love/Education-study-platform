import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import {
  fixtureJoinResponse,
  fixtureLobby,
  fixtureOtherLiveParticipant,
  fixturePreview,
  fixturePublicRoom,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../tests/helpers/fixtures';
import { waitForFiniteAnimations } from './helpers/animations';
import { installMockApi } from './helpers/mock-api';
import { installMockHallApi } from './helpers/mock-hall-api';
import { E2E_ORIGIN } from './helpers/origin';

test.use({ launchOptions: { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } });

const room = { ...fixturePublicRoom, id: '11111111-1111-4111-8111-111111111111' };
const sessionId = '22222222-2222-4222-8222-222222222222';
const api = 'http://127.0.0.1:4999/api';
const sizes = [[1440, 900], [1024, 768], [768, 1024], [375, 812], [320, 568]] as const;

const appearance = {
  skin: 3, face: 'A', hair: 'Bob', hairColor: 'hair_chest', top: 'Sweater',
  topColor: 'rust', bottom: 'Trousers', bottomColor: 'charcoal', acc: ['Glasses'],
};
const seating = {
  roomId: room.id,
  sessionId,
  seatRevision: 1,
  seats: [
    { seatId: 's01', userId: fixtureUser.id, connected: true, look: { catalogVersion: 1, revision: 1, appearance } },
    {
      seatId: 's02', userId: fixtureOtherLiveParticipant.userId, connected: true,
      look: { catalogVersion: 1, revision: 1, appearance: { ...appearance, skin: 4, hair: 'Braids', acc: [] } },
    },
  ],
};

/** Both sockets. Only this spec needs seating, so the shared fake stays as it is. */
async function installSeatedSocket(page: Page, cycleType: 'focus' | 'short_break') {
  const sockets = new Set<WebSocketRoute>();
  const joins = { count: 0 };
  let down = false;
  await page.routeWebSocket(/socket\.io/, (ws) => {
    if (down) return void ws.close();
    sockets.add(ws);
    ws.onClose(() => sockets.delete(ws));
    ws.send('0{"sid":"e2e","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}');
    ws.onMessage((raw) => {
      const msg = String(raw);
      if (msg === '2') return ws.send('3');
      if (msg.startsWith('40')) return ws.send('40{"sid":"e2e-ns"}');
      const [, ack, json] = /^42(\d*)(\[[\s\S]*\])$/.exec(msg) ?? [];
      if (!ack) return;
      const [event, payload] = JSON.parse(json) as [string, { lurk?: boolean; requestId?: string }];
      const answer = (data: unknown) => ws.send(`43${ack}${JSON.stringify([{ ok: true, data }])}`);
      if (event === 'hall:sync') answer({ epoch: 'e2e-epoch-1', revisions: { tables: 1, friends: 1, preferences: 1 } });
      if (event !== 'room:join') return answer({});
      joins.count += 1;
      answer({
        ...fixtureSnapshot,
        entryRequestId: payload.requestId,
        roomId: room.id,
        sessionId,
        serverTime: Date.now(),
        isLurker: Boolean(payload.lurk),
        seating: payload.lurk ? null : seating,
        timer: { status: 'running', cycleType, roomId: room.id, endsAt: Date.now() + 1_500_000, remainingMs: 1_500_000 },
        participants: [
          { ...fixtureSelfLiveParticipant, socketId: 'e2e-ns' },
          fixtureOtherLiveParticipant,
        ],
        messages: [],
      });
    });
  });
  return {
    joins,
    disconnect() {
      down = true;
      for (const ws of sockets) void ws.close();
    },
  };
}

async function setup(page: Page, cycleType: 'focus' | 'short_break' = 'short_break') {
  await installMockApi(page);
  await installMockHallApi(page, { hallRooms: [room], tables: [{ roomId: room.id, anchorId: 'L1', seats: [] }] });
  const socket = await installSeatedSocket(page, cycleType);
  const reply = (body: unknown) => ({
    json: body,
    headers: { 'access-control-allow-origin': E2E_ORIGIN, 'access-control-allow-credentials': 'true' },
  });
  await page.route(`${api}/auth/refresh`, (route) => route.fulfill(reply({ ok: true, accessToken: 'e2e-088d3', user: fixtureUser })));
  await page.route(`${api}/auth/me`, (route) => route.fulfill(reply({ ok: true, user: fixtureUser })));
  await page.route(/\/api\/rooms(\?.*)?$/, (route) => route.fulfill(reply({ ...fixtureLobby, publicRooms: [room] })));
  for (const key of [room.id, room.slug]) {
    await page.route(`${api}/rooms/${key}/preview`, (route) => route.fulfill(reply(fixturePreview({
      roomId: room.id, preview: { previewEnabled: true },
    }))));
  }
  await page.route(`${api}/rooms/${room.id}/join`, (route) =>
    route.fulfill(reply({ ...fixtureJoinResponse, room, sessionId })));
  await page.route(`${api}/rooms/${room.id}/leave`, (route) => route.fulfill(reply({ ok: true, message: 'Left.' })));
  return socket;
}

async function joinFromHall(page: Page) {
  await page.goto('/explore?view=hall');
  await expect(page.getByRole('application', { name: /3D reading hall/ })).toHaveAttribute('tabindex', '0', { timeout: 20_000 });
  await page.getByRole('searchbox', { name: 'Find a table or friend' }).click();
  await page.getByRole('button', { name: new RegExp(`^${room.title}`) }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sit down' }).click();
  await expect(page).toHaveURL(/\/rooms\//);
}

const stage = (page: Page) => page.getByRole('img', { name: 'Your table in 3D' });
const ready = (page: Page) => expect(stage(page)).toHaveAttribute('data-phase', 'ready', { timeout: 20_000 });
const leave = (page: Page) => page.getByRole('button', { name: 'Leave room' });
const draft = (page: Page) => page.getByLabel('Chat message', { exact: true });

/** Chat starts folded beside the scene on desktop. */
const openChat = (page: Page) => page.getByRole('group', { name: 'Chat and questions' }).getByRole('button', { name: /Chat/ }).click();

async function shot(page: Page, name: string, width: number, height: number) {
  await waitForFiniteAnimations(page);
  await page.screenshot({ path: `../artifacts/screenshots/088D3/${name}-${width}x${height}.png` });
}

for (const [width, height] of sizes) {
  test(`join from the hall, switch twice and leave with the keyboard open at ${width}×${height}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    const socket = await setup(page);
    await joinFromHall(page);
    await ready(page);
    await expect(stage(page).locator('canvas')).toHaveCount(1);
    await expect(leave(page)).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // Saved hair and outfit packs arrive after the first frame.
    await page.waitForTimeout(1_000);
    await shot(page, '3d', width, height);

    const phone = width < 1024;
    if (phone) await page.getByRole('navigation', { name: 'Study room views' }).getByRole('button', { name: /Chat/ }).click();
    else await openChat(page);
    await draft(page).fill('half a thought');
    if (phone) await page.getByRole('navigation', { name: 'Study room views' }).getByRole('button', { name: /Video/ }).click();

    for (let pass = 0; pass < 2; pass += 1) {
      await page.getByRole('button', { name: 'Switch to 2D view' }).click();
      await expect(stage(page)).toHaveCount(0);
      if (pass === 0) await shot(page, '2d', width, height);
      await page.getByRole('button', { name: 'Switch to 3D view' }).click();
      await ready(page);
      await expect(page.locator('canvas')).toHaveCount(1);
    }
    await expect(draft(page)).toHaveValue('half a thought');
    await expect(page.getByText(/^2[45]:\d\d$/).first()).toBeVisible();
    expect(socket.joins.count).toBe(1);

    // The soft keyboard: a short viewport with the message field focused.
    if (phone) {
      await page.getByRole('navigation', { name: 'Study room views' }).getByRole('button', { name: /Chat/ }).click();
      await page.setViewportSize({ width, height: Math.round(height * 0.6) });
    }
    await draft(page).focus();
    await expect(leave(page)).toBeInViewport();
    await shot(page, 'keyboard', width, height);
    await leave(page).click();
    await expect(stage(page)).toHaveCount(0);
    await expect(draft(page)).toHaveCount(0);
  });
}

test('during a focus timer the draft survives the folded chat and the timer runs on', async ({ page }) => {
  await setup(page, 'focus');
  await joinFromHall(page);
  await ready(page);
  const focusMode = page.getByRole('switch', { name: 'Focus Mode' });
  await expect(draft(page)).toBeHidden();
  await focusMode.click();
  await openChat(page);
  await draft(page).fill('written before folding');
  await focusMode.click();
  await expect(draft(page)).toBeHidden();

  const clock = page.getByText(/^2[45]:\d\d$/).first();
  const started = await clock.innerText();
  for (let pass = 0; pass < 2; pass += 1) {
    await page.getByRole('button', { name: 'Switch to 2D view' }).click();
    await page.getByRole('button', { name: 'Switch to 3D view' }).click();
    await ready(page);
  }
  await expect(draft(page)).toBeHidden();
  await expect.poll(() => clock.innerText()).not.toBe(started);
  expect((await clock.innerText()) < started).toBe(true);

  await focusMode.click();
  await expect(draft(page)).toHaveValue('written before folding');
});

test('a lost graphics context returns to 2D in place and keeps focus', async ({ page }) => {
  const socket = await setup(page);
  await joinFromHall(page);
  await ready(page);
  await openChat(page);
  await draft(page).fill('keep me');
  await draft(page).focus();
  await stage(page).locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
  });
  await expect(stage(page)).toHaveCount(0);
  await expect(draft(page)).toBeFocused();
  await expect(draft(page)).toHaveValue('keep me');
  await expect(page.getByText(/The 3D view stopped/)).toBeVisible();
  await shot(page, 'context-lost', 1440, 900);
  await page.getByRole('button', { name: 'Switch to 3D view' }).click();
  await ready(page);

  socket.disconnect();
  await expect(stage(page)).toHaveCount(0);
  await expect(leave(page)).toBeVisible();
  await shot(page, 'disconnected', 1440, 900);
});

test('a watcher stays in 2D with no seated scene', async ({ page }) => {
  await setup(page);
  await page.goto(`/rooms/${room.slug}`);
  await page.getByRole('button', { name: 'Watch silently' }).click();
  await expect(page.getByText('Room insight')).toBeVisible();
  await expect(page.getByRole('button', { name: /Switch to [23]D view/ })).toHaveCount(0);
  await expect(page.locator('canvas')).toHaveCount(0);
  await shot(page, 'watch', 1440, 900);
});
