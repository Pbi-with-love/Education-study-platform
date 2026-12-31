import { expect, test } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const SHOT_DIR = '../artifacts/screenshots/087';

test.describe('Spec 087 UI review layout and interaction regressions', () => {
  test('keeps usable study width at 1024px, usable study height at 320px, and reachable controls across 320/375/1024/1440', async ({
    page,
  }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await expect(page.getByText('Explore the Network')).toBeVisible();

    await page.goto('/rooms/dsa-graph-sprint');
    await expect(page.getByText('You see the chat only after joining.')).toBeVisible();
    await page.getByRole('button', { name: /^Join room$/i }).click();
    await expect(page.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeVisible();

    // 1440px: desktop 2-region layout + folded desktop alerts check
    const overflow1440 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow1440).toBeLessThanOrEqual(0);
    const study1440 = await page.locator('section[aria-label="Room video and insights"]').boundingBox();
    expect(study1440).not.toBeNull();
    expect(study1440!.width).toBeGreaterThanOrEqual(260);
    expect(study1440!.height).toBeGreaterThanOrEqual(300);
    await page.screenshot({ path: `${SHOT_DIR}/ui-review-1440.png` });

    // 1024px: study area must retain usable width (>= 220px) instead of squeezing to ~96px
    await page.setViewportSize({ width: 1024, height: 768 });
    const overflow1024 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow1024).toBeLessThanOrEqual(0);
    const study1024 = await page.locator('section[aria-label="Room video and insights"]').boundingBox();
    expect(study1024).not.toBeNull();
    expect(study1024!.width).toBeGreaterThanOrEqual(220);
    expect(study1024!.height).toBeGreaterThanOrEqual(200);
    await expect(page.getByRole('button', { name: /^Join video$/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /^More$/i })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/ui-review-1024.png` });

    // 375px: phone layout has usable study height and reachable controls
    await page.setViewportSize({ width: 375, height: 667 });
    const overflow375 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow375).toBeLessThanOrEqual(0);
    const study375 = await page.locator('section[aria-label="Room video and insights"]').boundingBox();
    expect(study375).not.toBeNull();
    expect(study375!.height).toBeGreaterThanOrEqual(120);
    await expect(page.getByRole('button', { name: /^Join video$/i })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/ui-review-375.png` });

    // 320x568: compact phone must NOT collapse study area to 0px height
    await page.setViewportSize({ width: 320, height: 568 });
    const overflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow320).toBeLessThanOrEqual(0);
    const study320 = await page.locator('section[aria-label="Room video and insights"]').boundingBox();
    expect(study320).not.toBeNull();
    expect(study320!.height).toBeGreaterThanOrEqual(120);
    await expect(page.getByRole('button', { name: /^Join video$/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Leave room$/i })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/ui-review-320.png` });
  });
});
