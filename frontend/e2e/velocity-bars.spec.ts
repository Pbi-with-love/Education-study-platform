import { expect, test } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const EXPECTED_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Today'] as const;

test.describe('Study Velocity chart bar heights', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('renders proportional bar heights in received order with Today last and no bar at 0', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /^Login$/i }).click();
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByPlaceholder('Minimum 8 characters').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await expect(page.getByText('Explore the Network')).toBeVisible();

    await page.locator('button', { hasText: 'Dashboard' }).first().click();
    await expect(page.getByText('Weekly Wrap')).toBeVisible();
    await expect(page.getByText('Study Velocity')).toBeVisible();

    const chartCard = page.locator('div.glass', { hasText: 'Study Velocity' });
    const chartList = chartCard.locator('ol').first();
    const items = chartList.locator('li');
    const bars = chartCard.locator('[data-gradient="chart"]');

    await expect(items).toHaveCount(7);
    // 7 days with one 0-minute day -> 6 bars rendered
    await expect(bars).toHaveCount(6);

    const rowBox = await chartList.boundingBox();
    expect(rowBox).not.toBeNull();
    const rowHeight = rowBox!.height;
    expect(rowHeight).toBeGreaterThan(0);

    // Non-zero bars are proportional (Tue 90m > Mon 45m) and tallest bar is over half the row
    const monBar = items.nth(0).locator('[data-gradient="chart"]');
    const tueBar = items.nth(1).locator('[data-gradient="chart"]');
    const zeroDayBar = items.nth(3).locator('[data-gradient="chart"]');
    await expect(zeroDayBar).toHaveCount(0);

    const monH = (await monBar.boundingBox())?.height ?? 0;
    const tueH = (await tueBar.boundingBox())?.height ?? 0;
    expect(tueH).toBeGreaterThan(rowHeight / 2);
    expect(tueH).toBeGreaterThan(monH);
    expect(monH).toBeGreaterThan(0);

    // Day labels appear in received order with Today last, sit below their bars, and align on one baseline
    const labelYs: number[] = [];
    for (let i = 0; i < EXPECTED_LABELS.length; i += 1) {
      const label = items.nth(i).getByText(EXPECTED_LABELS[i], { exact: true });
      const labelBox = await label.boundingBox();
      expect(labelBox).not.toBeNull();
      expect(labelBox!.y).toBeGreaterThanOrEqual(rowBox!.y - 1);
      expect(labelBox!.y + labelBox!.height).toBeLessThanOrEqual(
        rowBox!.y + rowBox!.height + 1,
      );
      const dayBar = items.nth(i).locator('[data-gradient="chart"]');
      if ((await dayBar.count()) > 0) {
        const barBox = await dayBar.boundingBox();
        expect(barBox).not.toBeNull();
        expect(barBox!.y + barBox!.height).toBeLessThanOrEqual(labelBox!.y + 1);
      }
      labelYs.push(labelBox!.y);
    }

    const minLabelY = Math.min(...labelYs);
    const maxLabelY = Math.max(...labelYs);
    expect(maxLabelY - minLabelY).toBeLessThanOrEqual(1);
  });

  test('keeps bar height ratios accurate at 1024px even with long values like 12 h 45 min', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.route('http://127.0.0.1:4999/api/users/metrics', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': 'http://127.0.0.1:3100',
          'access-control-allow-credentials': 'true',
        },
        body: JSON.stringify({
          ok: true,
          weeklyMinutes: [
            { date: '2026-12-14', minutes: 120 },
            { date: '2026-12-15', minutes: 765 }, // 12 h 45 min (wraps at 1024)
            { date: '2026-12-16', minutes: 720 }, // 12 h (does not wrap)
            { date: '2026-12-17', minutes: 0 },
            { date: '2026-12-18', minutes: 382 }, // ~50% of 765
            { date: '2026-12-19', minutes: 45 },
            { date: '2026-12-20', minutes: 60 },
          ],
          totalMinutes: 2092,
          focusMinutes: 1000,
          roomsJoined: 10,
          currentStreak: 3,
          messagesSent: 40,
        }),
      }),
    );

    await page.goto('/');
    await page.getByRole('button', { name: /^Login$/i }).click();
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByPlaceholder('Minimum 8 characters').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.locator('button', { hasText: 'Dashboard' }).first().click();

    await expect(page.getByText('12 h 45 min')).toBeVisible();
    const items = page.locator('div.glass', { hasText: 'Study Velocity' }).locator('ol li');
    const h765 = (await items.nth(1).locator('[data-gradient="chart"]').boundingBox())?.height ?? 0;
    const h720 = (await items.nth(2).locator('[data-gradient="chart"]').boundingBox())?.height ?? 0;
    const h382 = (await items.nth(4).locator('[data-gradient="chart"]').boundingBox())?.height ?? 0;

    // 765 min must be taller than 720 min, and 382 min must be ~50% of 765 min
    expect(h765).toBeGreaterThan(h720);
    expect(h382 / h765).toBeGreaterThan(0.45);
    expect(h382 / h765).toBeLessThan(0.55);
  });
});
