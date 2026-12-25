import { E2E_ORIGIN } from './helpers/origin';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const SHOTS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../artifacts/screenshots/030',
);

const CORS_HEADERS = {
  'access-control-allow-origin': E2E_ORIGIN,
  'access-control-allow-credentials': 'true',
};

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function assertClean(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow, `Horizontal overflow on ${label}`).toBe(false);

  const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(axe.violations, `Axe violations on ${label}`).toEqual([]);
}

async function snap(page: Page, name: string) {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`), fullPage: true });
}

test.describe('Spec 030: Progress, onboarding and settings', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('full flow at 1440, 1024, and 375 with axe, overflow, keyboard, reduced motion, and screenshots', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });

    // 1. Register -> lands on /onboarding
    await page.goto('/register');
    await page.getByPlaceholder('Alex Rivera').fill('Alex Rivera');
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Create Account/i }).click();

    await expect(page.getByText('What do you study?')).toBeVisible();
    await assertClean(page, 'onboarding@1440');
    await snap(page, 'onboarding-1440');

    await page.setViewportSize({ width: 1024, height: 900 });
    await assertClean(page, 'onboarding@1024');
    await snap(page, 'onboarding-1024');

    await page.setViewportSize({ width: 375, height: 812 });
    await assertClean(page, 'onboarding@375');
    await snap(page, 'onboarding-375');

    // Back to 1440, complete onboarding via keyboard
    await page.setViewportSize({ width: 1440, height: 900 });
    const algBtn = page.getByRole('button', { name: 'Algorithms' });
    await algBtn.focus();
    await page.keyboard.press('Enter');
    await expect(algBtn).toHaveAttribute('aria-pressed', 'true');

    const levelRadio = page.getByRole('radio', { name: /Intermediate/i });
    await levelRadio.focus();
    await page.keyboard.press('Space');
    await expect(levelRadio).toBeChecked();

    await page.getByRole('button', { name: 'Save' }).click();

    // 2. Explore with Sort control at 1440 and 375
    await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Sort' })).toBeVisible();
    await assertClean(page, 'explore@1440');
    await snap(page, 'explore-1440');

    await page.setViewportSize({ width: 375, height: 812 });
    await assertClean(page, 'explore@375');
    await snap(page, 'explore-375');
    await page.setViewportSize({ width: 1440, height: 900 });

    // 3. Dashboard loading & failed states axe clean
    let releaseMetrics!: () => void;
    const metricsGate = new Promise<void>((resolve) => {
      releaseMetrics = resolve;
    });
    await page.route('http://127.0.0.1:4999/api/users/metrics', async (route) => {
      await metricsGate;
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: false, code: 'INTERNAL', message: 'Metrics down' }),
      });
    });
    await page.locator('button', { hasText: 'Dashboard' }).first().click();
    await expect(page.getByText('Weekly Wrap')).toBeVisible();
    await assertClean(page, 'dashboard-loading@1440');

    releaseMetrics();
    await expect(page.getByText('Could not load this.')).toBeVisible();
    await assertClean(page, 'dashboard-failed@1440');

    await page.unroute('http://127.0.0.1:4999/api/users/metrics');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('6 h')).toBeVisible();

    const barTransition = await page
      .locator('[data-gradient="chart"]')
      .first()
      .evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(barTransition).toBe('0s');

    await assertClean(page, 'dashboard-filled@1440');
    await snap(page, 'dashboard-1440');

    await page.setViewportSize({ width: 1024, height: 900 });
    await assertClean(page, 'dashboard-filled@1024');
    await snap(page, 'dashboard-1024');

    await page.setViewportSize({ width: 375, height: 812 });
    await assertClean(page, 'dashboard-filled@375');
    await snap(page, 'dashboard-375');

    // 4. Dashboard empty at 1440 and 375
    await page.route('http://127.0.0.1:4999/api/users/metrics', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          weeklyMinutes: [],
          totalMinutes: 0,
          focusMinutes: 0,
          roomsJoined: 0,
          currentStreak: 0,
          messagesSent: 0,
        }),
      }),
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/dashboard');
    await expect(
      page.getByText('Nothing measured yet. Your study time appears here after your first session.'),
    ).toBeVisible();
    await assertClean(page, 'dashboard-empty@1440');
    await snap(page, 'dashboard-empty-1440');

    await page.setViewportSize({ width: 375, height: 812 });
    await assertClean(page, 'dashboard-empty@375');
    await snap(page, 'dashboard-empty-375');
    await page.setViewportSize({ width: 1440, height: 900 });

    // 5. Profile at 1440, 1024, 375
    await page.unroute('http://127.0.0.1:4999/api/users/metrics');
    await page.goto('/profile');
    await expect(page.getByText('Alex Rivera').first()).toBeVisible();
    await expect(page.getByText('First Room', { exact: true })).toBeVisible();
    await assertClean(page, 'profile@1440');
    await snap(page, 'profile-1440');

    await page.setViewportSize({ width: 1024, height: 900 });
    await assertClean(page, 'profile@1024');
    await snap(page, 'profile-1024');

    await page.setViewportSize({ width: 375, height: 812 });
    await assertClean(page, 'profile@375');
    await snap(page, 'profile-375');

    // Reach Settings from Profile on mobile (375 px)
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeVisible();
    await assertClean(page, 'settings@375');
    await snap(page, 'settings-375');

    // Delete dialog at 375 px
    await page.getByRole('button', { name: 'Delete account...' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await assertClean(page, 'delete-dialog@375');
    await snap(page, 'delete-dialog-375');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).not.toBeVisible();
    // Focus returns to the trigger and leaves the page scrolled; the screenshots start at the top.
    await expect(page.getByRole('button', { name: 'Delete account...' })).toBeFocused();
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      window.scrollTo(0, 0);
    });

    await page.setViewportSize({ width: 1024, height: 900 });
    await assertClean(page, 'settings@1024');
    await snap(page, 'settings-1024');

    await page.setViewportSize({ width: 1440, height: 900 });
    await assertClean(page, 'settings@1440');
    await snap(page, 'settings-1440');

    // 6. Delete dialog by keyboard: open with Enter, wrong password, then right password -> Landing
    const deleteTrigger = page.getByRole('button', { name: 'Delete account...' });
    await deleteTrigger.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await assertClean(page, 'delete-dialog@1440');
    await snap(page, 'delete-dialog-1440');

    await page.keyboard.type('wrong');
    await page.keyboard.press('Enter');
    await expect(page.getByText('The password is not correct.')).toBeVisible();
    await expect(page.getByLabel('Password')).toBeFocused();

    await page.keyboard.type('password123');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Your account was deleted.')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });
});
