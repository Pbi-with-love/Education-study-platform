import { expect, test, type Page } from '@playwright/test';
import { fixtureLobby, fixturePreview, fixturePublicRoom, fixtureUser } from '../tests/helpers/fixtures';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { installMockHallApi } from './helpers/mock-hall-api';
import { E2E_ORIGIN } from './helpers/origin';
import { waitForFiniteAnimations } from './helpers/animations';

test.use({ launchOptions: { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } });

const room = { ...fixturePublicRoom, id: '11111111-1111-4111-8111-111111111111' };
const api = 'http://127.0.0.1:4999/api';
const sizes = [[1440, 900], [1024, 768], [768, 1024], [375, 812], [320, 568]] as const;

async function setup(page: Page) {
  await installMockApi(page);
  await installFakeSocketIo(page);
  await installMockHallApi(page, { hallRooms: [room], tables: [{ roomId: room.id, anchorId: 'T1', seats: [] }] });
  const reply = (body: unknown, status = 200) => ({
    status, json: body,
    headers: { 'access-control-allow-origin': E2E_ORIGIN, 'access-control-allow-credentials': 'true' },
  });
  let blocked: 'ROOM_FULL' | 'ALREADY_SEATED' | null = null;
  let held: (() => void) | undefined;
  let joins = 0;
  let visibility: unknown;
  await page.route(`${api}/auth/refresh`, (route) => route.fulfill(reply({ ok: true, accessToken: 'e2e-088d2', user: fixtureUser })));
  await page.route(`${api}/auth/me`, (route) => route.fulfill(reply({ ok: true, user: fixtureUser })));
  await page.route(/\/api\/rooms(\?.*)?$/, (route) => route.fulfill(reply({ ...fixtureLobby, publicRooms: [room] })));
  await page.route(`${api}/rooms/${room.id}/preview`, (route) => route.fulfill(reply(fixturePreview({
    roomId: room.id, preview: { previewEnabled: true },
    join: { allowed: !blocked, code: blocked },
  }))));
  await page.route(`${api}/users/hall-visibility`, (route) => {
    if (route.request().method() === 'PUT') visibility = route.request().postDataJSON();
    return route.fallback();
  });
  await page.route(`${api}/rooms/${room.id}/join`, async (route) => {
    joins++;
    await new Promise<void>((resolve) => { held = resolve; });
    blocked = 'ROOM_FULL';
    await route.fulfill(reply({ ok: false, code: blocked, message: 'This table is full.' }, 409));
  });
  return { joins: () => joins, visibility: () => visibility, full: () => held?.(), conflict: () => { blocked = 'ALREADY_SEATED'; } };
}

for (const [width, height] of sizes) {
  test(`Preview discloses visibility and keeps the learner after the last seat is taken at ${width}×${height}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height });
    const harness = await setup(page);
    await page.goto('/explore?view=hall');
    await expect(page.getByRole('application', { name: /3D reading hall/ })).toHaveAttribute('tabindex', '0', { timeout: 20_000 });
    const search = page.getByRole('searchbox', { name: 'Find a table or friend' });
    const table = page.getByRole('button', { name: new RegExp(`^${room.title}`) });
    await search.click();
    await table.click();
    const preview = page.getByRole('dialog');
    const shot = async (name: string) => {
      await waitForFiniteAnimations(page);
      await page.screenshot({ path: `../artifacts/screenshots/088D2/${name}-${width}x${height}.png` });
    };

    await expect(preview.getByRole('radio', { name: 'Public', exact: true })).toBeChecked();
    await expect(preview.getByText(/eligible signed-in learner/)).toBeVisible();
    expect(harness.visibility()).toBeUndefined();
    await shot('first-seat');

    await preview.getByRole('radio', { name: 'Private', exact: true }).check();
    await preview.getByRole('button', { name: 'Sit down' }).click();
    await expect.poll(harness.joins).toBe(1);
    expect(harness.visibility()).toEqual({ value: 'private', expectedRevision: 0 });
    await expect(preview.getByRole('button', { name: 'Cancel entry' })).toBeVisible();
    await shot('waiting');

    harness.full();
    await expect(preview.getByRole('alert')).toContainText(/seat was taken|table is full/i);
    await expect(preview.getByRole('button', { name: 'Sit down' })).toBeDisabled();
    await expect(preview.getByRole('button', { name: 'Watch silently' })).toBeEnabled();
    await expect(page).toHaveURL(/\/explore/);
    expect(harness.joins()).toBe(1);
    await shot('full');

    await preview.getByRole('button', { name: 'Close', exact: true }).click();
    harness.conflict();
    await search.click();
    await table.click();
    await expect(preview.getByRole('status')).toContainText(/another table|another tab|before/i);
    await shot('conflict');
  });
}
