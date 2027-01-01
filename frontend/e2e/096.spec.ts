import { expect, test } from '@playwright/test';
import { fixtureLobby, fixturePreview, fixturePublicRoom, fixtureUser } from '../tests/helpers/fixtures';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { installMockHallApi } from './helpers/mock-hall-api';
import { E2E_ORIGIN } from './helpers/origin';

const room = { ...fixturePublicRoom, title: 'Graph Sprint', id: '11111111-1111-4111-8111-111111111111' };
const headers = { 'access-control-allow-origin': E2E_ORIGIN, 'access-control-allow-credentials': 'true' };

async function setup(page: import('@playwright/test').Page) {
  await installMockApi(page);
  await page.route('**/api/auth/refresh', (route) =>
    route.fulfill({ json: { ok: true, accessToken: 'e2e-096', user: fixtureUser }, headers }),
  );
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { ok: true, user: fixtureUser }, headers }),
  );
  await installFakeSocketIo(page);
  await page.route(/\/api\/rooms(\?.*)?$/, (route) =>
    route.fulfill({ json: { ...fixtureLobby, publicRooms: [room] }, headers }),
  );
  await page.route(/\/api\/rooms\/[^/]+\/preview/, (route) =>
    route.fulfill({ json: fixturePreview({ roomId: room.id, preview: { title: room.title } }), headers }),
  );
  await installMockHallApi(page, {
    hallRooms: [room],
    tables: [{ roomId: room.id, anchorId: 'L1', seats: [{ seatId: 's11', displayName: null, look: null }, { seatId: 's20', displayName: null, look: null }] }],
  });
}

test('an unknown map opens List and keeps search and Preview available', async ({ page }) => {
  await setup(page);
  let reads = 0;
  await page.route('**/api/rooms/hall-seating**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fallback();
    reads += 1;
    const time = Date.now();
    await route.fulfill({ headers, json: {
      ok: true, mapVersion: 999, tables: [{ roomId: room.id, anchorId: 'future-anchor', seats: [] }],
      stamp: { epoch: 'e2e-epoch-1', revision: 1, serverTime: new Date(time).toISOString(), validUntil: new Date(time + 30000).toISOString() },
    } });
  });
  await page.goto('/explore?view=hall');
  await expect(page.locator('[data-view="list"]')).toBeVisible();
  await page.getByRole('searchbox').last().fill('Graph');
  await page.getByRole('button', { name: /preview/i }).first().click();
  await expect(page.getByRole('dialog')).toContainText(room.title);
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  expect(reads).toBe(1);
});

for (const [width, height] of [[1440, 900], [1024, 768], [375, 812]]) {
  test(`Preview shows overflow at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await setup(page);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/explore?view=hall');
    await expect(page.getByRole('application', { name: /3D reading hall/ })).toHaveAttribute('tabindex', '0');
    await page.screenshot({ path: test.info().outputPath(`main-${width}.png`) });
    await page.getByRole('searchbox', { name: 'Find a table or friend' }).fill('Graph');
    await page.getByRole('button', { name: /^Graph Sprint/ }).click();
    const preview = page.getByRole('dialog');
    await expect(preview.getByText('+2')).toBeVisible();
    await expect(preview.getByText('2 more people')).toHaveCount(1);
    await page.screenshot({ path: test.info().outputPath(`preview-${width}.png`) });
    expect(errors).toEqual([]);
  });
}
