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

    // Non-zero bars are proportional (Tue 90m > Mon 45m)
    const monBar = items.nth(0).locator('[data-gradient="chart"]');
    const tueBar = items.nth(1).locator('[data-gradient="chart"]');
    const zeroDayBar = items.nth(3).locator('[data-gradient="chart"]');
    await expect(zeroDayBar).toHaveCount(0);

    const monH = (await monBar.boundingBox())?.height ?? 0;
    const tueH = (await tueBar.boundingBox())?.height ?? 0;
    expect(tueH).toBeGreaterThan(monH);
    expect(monH).toBeGreaterThan(0);

    // Day labels appear in received order with Today last and align on one baseline
    const labelYs: number[] = [];
    for (let i = 0; i < EXPECTED_LABELS.length; i += 1) {
      const label = items.nth(i).getByText(EXPECTED_LABELS[i], { exact: true });
      const labelBox = await label.boundingBox();
      expect(labelBox).not.toBeNull();
      expect(labelBox!.y).toBeGreaterThanOrEqual(rowBox!.y - 1);
      expect(labelBox!.y + labelBox!.height).toBeLessThanOrEqual(
        rowBox!.y + rowBox!.height + 1,
      );
      labelYs.push(labelBox!.y);
    }

    const minLabelY = Math.min(...labelYs);
    const maxLabelY = Math.max(...labelYs);
    expect(maxLabelY - minLabelY).toBeLessThanOrEqual(1);
  });
});
