import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 375, height: 667 },
] as const;

async function assertNoAxeViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`),
    `Axe violations on ${label}`,
  ).toEqual([]);
}

async function assertNoOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth, `Horizontal overflow on ${label}`).toBeLessThanOrEqual(
    overflow.clientWidth,
  );
}

test.describe('Auth pages redesign (Spec 057)', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('axe and no horizontal overflow for /login and /register at 1440, 1024, 768, 375', async ({
    page,
  }) => {
    // The login picture fades in for 0.3 s; axe would read half-transparent text.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const path of ['/login', '/register'] as const) {
      for (const vp of VIEWPORTS) {
        await page.setViewportSize(vp);
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

        await assertNoOverflow(page, `${path}@${vp.width}x${vp.height}`);
        await assertNoAxeViolations(page, `${path}@${vp.width}x${vp.height}`);
      }
    }
  });

  test('login button is fully in view at 375x667 without scrolling and brand mark is visible', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await expect(page.getByText('NEXUS').first()).toBeVisible();

    const signInButton = page.getByRole('button', { name: /Sign in/i });
    await expect(signInButton).toBeVisible();
    const box = await signInButton.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(667);
  });

  test('switching between Login and Register does not jump the page', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');

    const tablist = page.getByRole('tablist');
    await expect(tablist).toBeVisible();
    const before = await tablist.boundingBox();
    expect(before).not.toBeNull();

    await page.getByRole('tab', { name: /^Register$/i }).click();
    await expect(page.getByLabel('Username')).toBeVisible();
    const after = await tablist.boundingBox();
    expect(after).not.toBeNull();

    expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(1);
  });

  test('password show/hide button has 44px target and error appears without layout jump', async ({
    page,
  }) => {
    await page.route('**/api/auth/login', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ ok: false, message: 'Invalid credentials.' }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');

    const toggle = page.getByRole('button', { name: /Show password/i });
    await expect(toggle).toBeVisible();
    const toggleBox = await toggle.boundingBox();
    expect(toggleBox).not.toBeNull();
    expect(toggleBox!.width).toBeGreaterThanOrEqual(44);
    expect(toggleBox!.height).toBeGreaterThanOrEqual(44);

    const signInButton = page.getByRole('button', { name: /Sign in/i });
    const btnBefore = await signInButton.boundingBox();
    expect(btnBefore).not.toBeNull();

    await page.getByLabel('Email').fill('alex@example.com');
    await page.getByLabel('Password').fill('wrongpass');
    await signInButton.click();

    await expect(page.getByRole('alert')).toHaveText('Invalid credentials.');
    const btnAfter = await signInButton.boundingBox();
    expect(btnAfter).not.toBeNull();
    expect(Math.abs(btnAfter!.y - btnBefore!.y)).toBeLessThanOrEqual(1);
  });
});
