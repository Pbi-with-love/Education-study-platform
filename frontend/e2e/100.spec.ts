import { expect, test, type Page } from '@playwright/test';
import { avatarLookSchema, type Room, type RoomSnapshot } from '@nexus/contracts';
import { fixtureJoinResponse, fixtureLobby, fixturePreview, fixturePublicRoom, fixtureUser } from '../tests/helpers/fixtures';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { installMockHallApi } from './helpers/mock-hall-api';
import { E2E_ORIGIN } from './helpers/origin';

const API = 'http://127.0.0.1:4999/api';
const CORS = { 'access-control-allow-origin': E2E_ORIGIN, 'access-control-allow-credentials': 'true' };
const SHOTS = '../artifacts/screenshots/100';
const room = {
  ...fixturePublicRoom, id: '11111111-1111-4111-8111-111111111111', slug: 'graph-sprint', title: 'Graph Sprint',
} as Room;
const sessionId = '22222222-2222-4222-8222-222222222222';
const seating: NonNullable<RoomSnapshot['seating']> = {
  roomId: room.id,
  sessionId,
  seatRevision: 1,
  seats: [{
    seatId: 's03', userId: fixtureUser.id, connected: true,
    look: avatarLookSchema.parse({ catalogVersion: 1, revision: 1, appearance: {
      skin: 3, face: 'A', hair: 'Bob', hairColor: 'hair_chest', top: 'Sweater',
      topColor: 'rust', bottom: 'Trousers', bottomColor: 'charcoal', acc: [],
    } }),
  }],
};

async function setup(page: Page) {
  await installMockApi(page);
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
  await page.route(`${API}/auth/refresh`, (route) => route.fulfill(json({ ok: true, accessToken: 'e2e-100', user: fixtureUser })));
  await page.route(`${API}/auth/me`, (route) => route.fulfill(json({ ok: true, user: fixtureUser })));
  await page.route(/\/api\/rooms(\?.*)?$/, (route) =>
    route.request().method() === 'GET' ? route.fulfill(json({ ...fixtureLobby, publicRooms: [room] })) : route.fallback(),
  );
  await page.route(/\/api\/rooms\/[^/]+\/preview/, (route) =>
    route.fulfill(json(fixturePreview({ roomId: room.id, preview: { title: room.title, slug: room.slug } }))),
  );
  await installMockHallApi(page, { hallRooms: [room], tables: [{ roomId: room.id, anchorId: 'L3', seats: [{ seatId: 's01', displayName: null, look: null }] }] });
  const joins = { count: 0 };
  await page.route(/\/api\/rooms\/[^/]+\/join$/, (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    joins.count += 1;
    return route.fulfill(json({
      ...fixtureJoinResponse, room: { ...fixtureJoinResponse.room, ...room }, sessionId, messages: [],
      entry: { state: 'pending', roomId: room.id, sessionId, seatId: 's03', seatRevision: 1 },
    }));
  });
  const socket = await installFakeSocketIo(page, { seating, sessionId });
  return { joins, socket };
}

const stage = (page: Page) => page.getByRole('application', { name: /3D reading hall/ });

async function openPreview(page: Page) {
  await page.goto('/explore?view=hall');
  await expect(stage(page)).toHaveAttribute('tabindex', '0', { timeout: 20_000 });
  await expect(page.getByText('Opening the reading hall…')).toHaveCount(0);
  await page.waitForTimeout(2000);
  // The top of the Graph Sprint table (L3) as drawn from the spawn at 1440x900.
  await page.mouse.click(340, 528);
  const button = page.getByRole('dialog').getByRole('button', { name: 'Sit down' });
  await expect(button).toBeVisible({ timeout: 20_000 });
  return button;
}

test('100: a table click, Sit down, the chair moves, then the room opens', async ({ page }) => {
  test.setTimeout(90_000);
  const { joins } = await setup(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const button = await openPreview(page);

  await page.screenshot({ path: test.info().outputPath('before.png') });
  await button.click();
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-hall-sitting', '');
  const started = Date.now();
  await expect(page.getByRole('dialog').getByRole('status').filter({ hasText: 'Joining' })).toHaveCount(1);
  expect(await page.getByRole('region', { name: 'Active study room bar' }).isVisible()).toBe(false);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${SHOTS}/1-chair-out.png` });
  // Timed from the click: a screenshot on a busy machine can take a second.
  await page.waitForTimeout(Math.max(0, 1150 - (Date.now() - started)));
  expect(page.url()).toContain('/explore');
  await page.screenshot({ path: `${SHOTS}/2-sitting.png` });
  await expect(page).toHaveURL(/\/rooms\/graph-sprint/, { timeout: 5_000 });
  const took = Date.now() - started;
  console.log(`100 sit-to-room ${took} ms, joins ${joins.count}`);
  expect(took).toBeGreaterThan(1500);
  expect(took).toBeLessThan(3600);
  expect(joins.count).toBe(1);
  await expect(html).not.toHaveAttribute('data-hall-sitting', '');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${SHOTS}/3-room.png` });
  expect(errors).toEqual([]);
});

test('100: a stay that ends during the animation keeps the learner in the hall', async ({ page }) => {
  test.setTimeout(90_000);
  const { socket } = await setup(page);
  const button = await openPreview(page);
  await button.click();
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-hall-sitting', '');
  await socket.emit('room:closed', { roomId: room.id, message: 'Closed during animation' });
  await expect(page.getByText('Closed during animation')).toBeVisible();
  await expect(html).not.toHaveAttribute('data-hall-sitting', '');
  await expect(page).toHaveURL(/\/explore\?view=hall/);
});

test.describe('phone sit-down', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test('100: the chair stays in frame on a phone', async ({ page }) => {
    test.setTimeout(90_000);
    await setup(page);
    await page.goto('/explore?view=hall');
    await expect(stage(page)).toHaveAttribute('tabindex', '0', { timeout: 20_000 });
    await page.getByRole('searchbox', { name: 'Find a table or friend' }).fill(room.title);
    await page.getByRole('button', { name: new RegExp(`^${room.title}`) }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Sit down' }).click();
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-hall-sitting', '');
    expect(await page.getByRole('region', { name: 'Active study room bar' }).isVisible()).toBe(false);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/chair-375.png` });
    await expect(page).toHaveURL(/\/rooms\/graph-sprint/);
  });
});
