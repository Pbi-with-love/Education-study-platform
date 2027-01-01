import { expect, test } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

async function signIn(page: import('@playwright/test').Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
}

test.describe('Spec 087 — Call review mobile Return hit-test regressions', () => {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 812 },
  ]) {
    test(`Dashboard Return button is above mobile nav and receives real clicks at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await installMockApi(page);
      await installFakeSocketIo(page);

      await signIn(page);
      await page.goto('/rooms/dsa-graph-sprint');
      await page.getByRole('button', { name: /^Join room$/i }).click();
      await expect(page.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeVisible();

      // Navigate to Dashboard via mobile nav
      await page.getByRole('button', { name: /Dashboard/i }).last().click();
      const bar = page.getByRole('region', { name: /Active study room bar/i });
      await expect(bar).toBeVisible();

      const returnBtn = bar.getByRole('button', { name: /^Return$/i });
      await expect(returnBtn).toBeVisible();

      // Hit-test at the center of the Return button must target Return, NOT mobile nav
      const box = await returnBtn.boundingBox();
      expect(box).not.toBeNull();
      const hitTargetText = await page.evaluate(
        ({ x, y }) => {
          const el = document.elementFromPoint(x, y);
          return el?.closest('button')?.textContent?.trim() ?? '';
        },
        { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
      );
      expect(hitTargetText).toBe('Return');

      // Real pointer click must navigate back to the active room
      await returnBtn.click();
      await expect(page.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeVisible();
    });
  }
});
