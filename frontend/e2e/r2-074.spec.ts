import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { RoomPreviewResponse } from '@nexus/contracts';
import { fixturePreview } from '../tests/helpers/fixtures';
import { waitForFiniteAnimations } from './helpers/animations';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { E2E_ORIGIN } from './helpers/origin';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const QUIET_BUTTON = 'Join with camera & mic off';

async function assertClean(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, `${label}: horizontal overflow ${overflow}px`).toBeLessThanOrEqual(1);

  const axe = await new AxeBuilder({ page })
    .withTags(WCAG_TAGS)
    .exclude('video')
    .analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`),
    `${label}: axe violations`,
  ).toEqual([]);
}

async function expectTouchTargets(controls: Locator[]) {
  for (const control of controls) {
    const box = await control.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  }
}

async function installMediaSpy(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __mediaRequests: unknown[] }).__mediaRequests = [];
    const md = navigator.mediaDevices;
    if (md && typeof md.getUserMedia === 'function') {
      const orig = md.getUserMedia.bind(md);
      md.getUserMedia = (constraints?: MediaStreamConstraints) => {
        (window as unknown as { __mediaRequests: unknown[] }).__mediaRequests.push(constraints ?? null);
        return orig(constraints);
      };
    }
  });
}

async function getMediaRequests(page: Page): Promise<unknown[]> {
  return page.evaluate(() => (window as unknown as { __mediaRequests?: unknown[] }).__mediaRequests ?? []);
}

async function loginToPreview(page: Page, opts: { camera?: boolean; microphone?: boolean } = {}) {
  await page.addInitScript(
    ({ cam, mic }) => {
      if (cam !== undefined) window.localStorage.setItem('nexus.preference.camera', String(cam));
      if (mic !== undefined) window.localStorage.setItem('nexus.preference.microphone', String(mic));
    },
    { cam: opts.camera, mic: opts.microphone },
  );
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();

  await page.goto('/rooms/dsa-graph-sprint');
  await expect(page.getByText('You see the chat only after joining.')).toBeVisible();
}

async function overridePreview(page: Page, preview: RoomPreviewResponse) {
  await page.route('http://127.0.0.1:4999/api/rooms/*/preview*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': E2E_ORIGIN,
        'access-control-allow-credentials': 'true',
      },
      body: JSON.stringify(preview),
    }),
  );
}

test.describe('Spec 074: Quiet member entry from RoomPreview', () => {
  test('1440: joins with devices off without changing saved preferences, then verifies normal join and Watch silently', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMediaSpy(page);
    await installMockApi(page);
    await installFakeSocketIo(page);

    await loginToPreview(page, { camera: true, microphone: true });

    const quietBtn = page.getByRole('button', { name: QUIET_BUTTON });
    await expect(quietBtn).toBeVisible();
    await expect(page.getByText(/visible member/i)).toBeVisible();
    await expect(page.getByText(/without changing your saved camera and mic settings/i)).toBeVisible();
    await assertClean(page, '1440 preview with quiet entry');

    // Keyboard activate quiet entry
    await quietBtn.focus();
    await expect(quietBtn).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
    await expect(page.getByPlaceholder('Send a message...')).toBeVisible();
    expect(await getMediaRequests(page)).toHaveLength(0);

    // Leave room and return to preview: saved preferences must still be on
    await page.getByRole('button', { name: /^Leave$/i }).click();
    await expect(page).toHaveURL(/\/sessions\/session-1\/summary/);

    await page.goto('/rooms/dsa-graph-sprint');
    await expect(page.getByRole('switch', { name: 'Camera' })).toBeChecked();
    await expect(page.getByRole('switch', { name: 'Microphone' })).toBeChecked();
    await expect(page.getByRole('button', { name: QUIET_BUTTON })).toBeVisible();

    // Turning both switches off hides the quiet-entry button to avoid duplicates
    await page.getByRole('switch', { name: 'Camera' }).click();
    await page.getByRole('switch', { name: 'Microphone' }).click();
    await expect(page.getByRole('button', { name: QUIET_BUTTON })).toHaveCount(0);

    // Ordinary Join room still works
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();

    // Leave and test Watch silently
    await page.getByRole('button', { name: /^Leave$/i }).click();
    await expect(page).toHaveURL(/\/sessions\/session-1\/summary/);

    await page.goto('/rooms/dsa-graph-sprint');
    await page.getByRole('button', { name: 'Watch silently' }).click();
    await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
    await expect(page.getByPlaceholder('Send a message...')).toHaveCount(0);
  });

  test('1024: denied join disables quiet entry with refusal message while Watch silently stays available', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await installMockApi(page);
    await installFakeSocketIo(page);
    await overridePreview(
      page,
      fixturePreview({
        join: { allowed: false, code: 'ROOM_FULL' },
        silent: { allowed: true, code: null },
      }),
    );

    await loginToPreview(page, { camera: true, microphone: true });

    await expect(page.getByText('This room is full. You can still watch silently.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Join room', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: QUIET_BUTTON })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Watch silently' })).toBeEnabled();
    await assertClean(page, '1024 denied preview');
  });

  test('375: readable phone controls, >=44px touch targets, failure recovery and retry without overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installMediaSpy(page);
    await installMockApi(page);
    await installFakeSocketIo(page);

    let joinAttempts = 0;
    await page.route('http://127.0.0.1:4999/api/rooms/room-1/join', async (route) => {
      joinAttempts += 1;
      if (joinAttempts === 1) {
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          headers: {
            'access-control-allow-origin': E2E_ORIGIN,
            'access-control-allow-credentials': 'true',
          },
          body: JSON.stringify({ ok: false, code: 'INTERNAL', message: 'Something went wrong.' }),
        });
      }
      return route.fallback();
    });

    await loginToPreview(page, { camera: true, microphone: true });

    const quietBtn = page.getByRole('button', { name: QUIET_BUTTON });
    await expect(quietBtn).toBeVisible();
    await expectTouchTargets([
      page.getByRole('switch', { name: 'Camera' }),
      page.getByRole('switch', { name: 'Microphone' }),
      page.getByRole('button', { name: 'Join room', exact: true }),
      quietBtn,
      page.getByRole('button', { name: 'Watch silently' }),
    ]);
    await assertClean(page, '375 preview with quiet entry');

    // First attempt fails -> error alert shown, button recovers
    await quietBtn.click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(quietBtn).toBeEnabled();
    await waitForFiniteAnimations(page);
    await assertClean(page, '375 preview after failed quiet join');

    // Retry succeeds with no device acquisition
    await quietBtn.click();
    await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
    expect(await getMediaRequests(page)).toHaveLength(0);
  });
});
