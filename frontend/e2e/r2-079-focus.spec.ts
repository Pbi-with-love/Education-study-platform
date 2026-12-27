import { expect, test, type Page } from '@playwright/test';
import { E2E_ORIGIN } from './helpers/origin';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { fixtureUser } from '../tests/helpers/fixtures';

const CORS_HEADERS = {
  'access-control-allow-origin': E2E_ORIGIN,
  'access-control-allow-credentials': 'true',
};

async function authenticate(page: Page) {
  await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify({ ok: true, accessToken: 'e2e-token-079-focus', user: fixtureUser }),
    }),
  );
  await page.route('http://127.0.0.1:4999/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify({ ok: true, user: fixtureUser }),
    }),
  );
}

test.describe('Spec 079: FilterBar keyboard focus across 640/639 breakpoint transitions', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
    await authenticate(page);
  });

  test('640 -> 639 with Level focused preserves focus (not BODY), Tab does not skip to Clear, and timer survives', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 640, height: 812 });
    await page.goto('/explore?level=advanced');
    await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();

    // Start Quick study timer to verify it survives breakpoint focus preservation
    const quickStudy = page.getByRole('button', { name: /Quick study/i });
    await quickStudy.click();
    const dialog = page.getByRole('dialog', { name: /Quick study/i });
    await dialog.getByRole('button', { name: /^Start$/i }).click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(quickStudy).toBeFocused();
    await expect(quickStudy).toContainText(/25:00|24:5\d/);

    const level = page.getByRole('combobox', { name: 'Level' });
    await level.focus();
    await expect(level).toBeFocused();

    // Collapse across sm breakpoint (640 -> 639) while disclosure was previously closed
    await page.setViewportSize({ width: 639, height: 812 });

    const filtersToggle = page.getByRole('button', { name: /^Filters/i });
    await expect(filtersToggle).toBeVisible();

    const activeInfo = await page.evaluate(() => ({
      tag: document.activeElement?.tagName ?? '',
      label: document.activeElement?.getAttribute('aria-label') ?? '',
      text: (document.activeElement?.textContent ?? '').trim(),
    }));
    expect(activeInfo.tag, 'Focus must not drop to BODY on 640 -> 639').not.toBe('BODY');

    const isExpanded = (await filtersToggle.getAttribute('aria-expanded')) === 'true';
    if (isExpanded) {
      await expect(level).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('combobox', { name: 'State' })).toBeFocused();
    } else {
      await expect(filtersToggle).toBeFocused();
    }

    await expect(quickStudy).toContainText(/25:00|24:5\d/);
  });

  test('639 -> 640 with Filters focused moves focus to Topic instead of BODY', async ({ page }) => {
    await page.setViewportSize({ width: 639, height: 812 });
    await page.goto('/explore');
    await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();

    const filtersToggle = page.getByRole('button', { name: /^Filters/i });
    await filtersToggle.focus();
    await expect(filtersToggle).toBeFocused();

    await page.setViewportSize({ width: 640, height: 812 });

    const topic = page.getByRole('combobox', { name: 'Topic' });
    await expect(topic).toBeVisible();
    await expect(topic).toBeFocused();
  });

  test('breakpoint changes do not steal focus from unrelated controls', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 812 });
    await page.goto('/explore');
    await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();

    const quickStudy = page.getByRole('button', { name: /Quick study/i });
    await quickStudy.focus();
    await expect(quickStudy).toBeFocused();

    await page.setViewportSize({ width: 639, height: 812 });
    await expect(quickStudy).toBeFocused();
    await expect(page.getByRole('button', { name: /^Filters/i })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    await page.setViewportSize({ width: 640, height: 812 });
    await expect(quickStudy).toBeFocused();
  });
});
