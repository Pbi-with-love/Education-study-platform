import { expect, test } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

test.describe('Study Velocity chart bar heights', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('renders proportional bar heights with aligned day labels inside the chart row', async ({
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
    const chartRow = chartCard.locator('.h-48').first();
    const bars = chartCard.locator('.bg-gradient-to-t');

    await expect(bars).toHaveCount(7);

    const rowBox = await chartRow.boundingBox();
    expect(rowBox).not.toBeNull();
    const rowHeight = rowBox!.height;
    expect(rowHeight).toBeGreaterThan(0);

    // DAYS order in Dashboard.tsx: 0=Mon (45m, 50%), 1=Tue (90m, 100%), 2=Wed (60m, 67%), 6=Sun (0m, 2% min)
    // Poll until the 1s + staggered delay animations settle.
    await expect
      .poll(async () => (await bars.nth(1).boundingBox())?.height ?? 0, {
        timeout: 5000,
      })
      .toBeGreaterThan(rowHeight / 2);

    await expect
      .poll(
        async () => {
          const monH = (await bars.nth(0).boundingBox())?.height ?? 0;
          const tueH = (await bars.nth(1).boundingBox())?.height ?? 0;
          const sunH = (await bars.nth(6).boundingBox())?.height ?? 0;
          return (
            tueH > rowHeight / 2 &&
            monH > 0 &&
            monH < tueH &&
            sunH > 0 &&
            sunH < monH
          );
        },
        { timeout: 5000 },
      )
      .toBe(true);

    // Verify day labels stay inside the chart row, align on one baseline, and sit below their bars.
    const labelYs: number[] = [];
    for (let i = 0; i < DAYS.length; i += 1) {
      const label = chartRow.getByText(DAYS[i], { exact: true });
      const labelBox = await label.boundingBox();
      const barBox = await bars.nth(i).boundingBox();
      expect(labelBox).not.toBeNull();
      expect(barBox).not.toBeNull();
      expect(labelBox!.y).toBeGreaterThanOrEqual(rowBox!.y - 1);
      expect(labelBox!.y + labelBox!.height).toBeLessThanOrEqual(
        rowBox!.y + rowBox!.height + 1,
      );
      expect(barBox!.y + barBox!.height).toBeLessThanOrEqual(labelBox!.y + 1);
      labelYs.push(labelBox!.y);
    }

    const minLabelY = Math.min(...labelYs);
    const maxLabelY = Math.max(...labelYs);
    expect(maxLabelY - minLabelY).toBeLessThanOrEqual(1);
  });
});
