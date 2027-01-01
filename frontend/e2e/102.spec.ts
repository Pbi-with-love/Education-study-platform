import { expect, test } from '@playwright/test';
import { enterThroughPreview } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { E2E_ORIGIN } from './helpers/origin';

for (const [width, height] of [[1440, 900], [375, 812]]) {
  test(`Plan opens directly and returns focus at ${width}×${height}`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.setViewportSize({ width, height });
    await installMockApi(page);
    await installFakeSocketIo(page);
    await page.route('http://127.0.0.1:4999/api/users/study-plan', (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      return route.fulfill({
        headers: {
          'access-control-allow-origin': E2E_ORIGIN,
          'access-control-allow-credentials': 'true',
        },
        json: { ok: true, plan: {
          version: 1,
          items: [{ id: 'task-1', text: 'Review graph notes', done: false }],
          currentId: null,
        } },
      });
    });

    await page.goto('/login');
    await page.getByLabel('Email').fill('alex@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await expect(page.getByText('Explore the Network')).toBeVisible();
    await page.goto('/rooms/dsa-graph-sprint');
    await enterThroughPreview(page);

    const opener = page.getByRole('button', { name: 'Plan', exact: true });
    const sheet = page.getByRole('dialog', { name: 'My study plan' });
    for (const dismiss of ['Close', 'Escape', 'Cancel']) {
      await opener.click();
      await expect(sheet.getByText('Review graph notes')).toBeVisible();
      await expect(page.getByRole('dialog', { includeHidden: true })).toHaveCount(1);
      if (dismiss === 'Close') {
        await page.screenshot({
          path: `../artifacts/screenshots/102/plan-${width}x${height}.png`,
          animations: 'disabled',
        });
        await sheet.getByLabel('New task').fill('Unsaved graph exercise');
        await sheet.getByRole('button', { name: 'Add task' }).click();
        await expect(sheet.getByText('Unsaved graph exercise')).toBeVisible();
      } else {
        await expect(sheet.getByText('Unsaved graph exercise')).toHaveCount(0);
      }

      if (dismiss === 'Escape') {
        await page.keyboard.press('Escape');
      } else {
        await sheet.getByRole('button', { name: dismiss, exact: true }).click();
      }
      await expect(sheet).toBeHidden();
      await expect(opener).toBeFocused();
    }
    expect(pageErrors).toEqual([]);
  });
}
