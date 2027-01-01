import { expect, test, type Page } from '@playwright/test';
import { avatarAppearanceSchema, type Room } from '@nexus/contracts';
import * as THREE from 'three';
import probes from '../public/hall/probes.json' with { type: 'json' };
import { fixtureLobby, fixturePreview, fixturePublicRoom, fixtureUser } from '../tests/helpers/fixtures';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { installMockHallApi } from './helpers/mock-hall-api';
import { E2E_ORIGIN } from './helpers/origin';

const seatLook = {
  catalogVersion: 1 as const,
  revision: 0,
  appearance: avatarAppearanceSchema.parse({
    skin: 1, face: 'A', hair: 'Tousled', top: 'Sweater', topColor: 'rust',
    bottom: 'Trousers', bottomColor: 'charcoal', acc: ['Headphones'],
  }),
};

const API = 'http://127.0.0.1:4999/api';
const CORS = { 'access-control-allow-origin': E2E_ORIGIN, 'access-control-allow-credentials': 'true' };

const GRAPH_ANCHOR = 'L1';
const READING_ANCHOR = 'L5'; // L2 is outside the phone camera's view from spawn.
const ALGEBRA_ANCHOR = 'L3';

const ROOMS = ['Graph Sprint', 'Quiet Reading', 'Linear Algebra Club'].map(
  (title, i) =>
    ({
      ...fixturePublicRoom,
      id: `${i + 1}1111111-1111-4111-8111-111111111111`,
      slug: title.toLowerCase().replace(/ /g, '-'),
      title,
    }) as Room,
);

async function setup(page: Page) {
  await installMockApi(page);
  await installFakeSocketIo(page);
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
  await page.route(`${API}/auth/refresh`, (route) => route.fulfill(json({ ok: true, accessToken: 'e2e-088g', user: fixtureUser })));
  await page.route(`${API}/auth/me`, (route) => route.fulfill(json({ ok: true, user: fixtureUser })));
  await page.route(/\/api\/rooms(\?.*)?$/, (route) =>
    route.request().method() === 'GET' ? route.fulfill(json({ ...fixtureLobby, publicRooms: ROOMS })) : route.fallback(),
  );
  await page.route(/\/api\/rooms\/[^/]+\/preview/, (route) => {
    const id = new URL(route.request().url()).pathname.split('/')[3];
    const room = ROOMS.find((r) => r.id === id) ?? ROOMS[0];
    return route.fulfill(json(fixturePreview({ roomId: id, preview: { title: room.title, slug: room.slug ?? '' } })));
  });
  await installMockHallApi(page, {
    hallRooms: ROOMS,
    tables: ROOMS.map((room, i) => ({
      roomId: room.id,
      anchorId: ([GRAPH_ANCHOR, READING_ANCHOR, ALGEBRA_ANCHOR] as const)[i],
      seats: i === 0 ? [{ seatId: 's01', displayName: 'Lan', look: seatLook }] : [],
    })),
  });
}

const stage = (page: Page) => page.getByRole('application', { name: /3D reading hall/ });

/** Where the top of a table (positions from probes.json) is on screen, seen from the spawn. */
async function tablePoint(page: Page, anchor: keyof typeof probes.tables) {
  const box = (await stage(page).locator('canvas').boundingBox())!;
  const { fov, eye, look } = box.width < 600 ? probes.views.hero_phone : probes.views.hero;
  const camera = new THREE.PerspectiveCamera(fov, box.width / box.height, 0.1, 120);
  camera.position.set(eye[0], eye[2], -eye[1]);
  camera.lookAt(look[0], look[2], -look[1]);
  camera.updateMatrixWorld();
  const [x, y] = probes.tables[anchor];
  const p = new THREE.Vector3(x, 0.8, -y).project(camera);
  const point = { x: box.x + ((p.x + 1) / 2) * box.width, y: box.y + ((1 - p.y) / 2) * box.height };
  // The table itself is under the pointer, no tag or bar.
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, point)).toBe('CANVAS');
  return point;
}

async function open(page: Page) {
  await setup(page);
  await page.goto('/explore?view=hall');
  await expect(stage(page)).toHaveAttribute('tabindex', '0', { timeout: 20_000 });
  await expect(page.getByText('Opening the reading hall…')).toHaveCount(0);
  await expect(page.locator('[data-hall-tag="true"], [data-hall-chip]').first()).toBeAttached();
  await page.waitForTimeout(1000);
}

const tag = (page: Page) => page.locator('[data-hall-tag="true"]');
const sit = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Sit down' });

async function walkThenPreview(page: Page, press: () => Promise<void>, title: string, shot: (name: string) => string) {
  await press();
  await expect(tag(page)).toContainText(title);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.waitForTimeout(700);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.screenshot({ path: shot('walking') });
  await expect(sit(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.getByRole('dialog')).toContainText(title);
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true);
  await page.screenshot({ path: shot('arrived') });
}

test.describe('Spec 088G: walk to a table, then Preview', () => {
  test.setTimeout(90_000);

  test('a mouse click walks to the table; a movement key cancels', async ({ page }, info) => {
    await open(page);
    const first = await tablePoint(page, ALGEBRA_ANCHOR);
    await walkThenPreview(page, () => page.mouse.click(first.x, first.y), 'Linear Algebra Club', (n) => info.outputPath(`${n}-1440.png`));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // A new visit, so the camera is at the spawn again.
    await page.reload();
    await expect(stage(page)).toHaveAttribute('tabindex', '0', { timeout: 20_000 });
    await page.waitForTimeout(1500);
    const again = await tablePoint(page, ALGEBRA_ANCHOR);
    await page.mouse.click(again.x, again.y);
    await page.waitForTimeout(500);
    await page.keyboard.down('s');
    await page.waitForTimeout(200);
    await page.keyboard.up('s');
    await page.waitForTimeout(6000);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test.describe('touch', () => {
    test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

    test('a tap walks to the table, then opens Preview', async ({ page }, info) => {
      await open(page);
      const point = await tablePoint(page, READING_ANCHOR);
      await walkThenPreview(page, () => page.touchscreen.tap(point.x, point.y), 'Quiet Reading', (n) => info.outputPath(`${n}-375.png`));
    });
  });
});
