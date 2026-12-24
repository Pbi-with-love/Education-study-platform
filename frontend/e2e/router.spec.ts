import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test.describe('Frontend E2E router & room link flows', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('F5 on /dashboard keeps /dashboard and login', async ({ page }) => {
    await page.goto('/login');
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByPlaceholder('Minimum 8 characters').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await expect(page.getByText('Explore the Network')).toBeVisible();

    await page.locator('button', { hasText: 'Dashboard' }).first().click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText('Weekly Wrap')).toBeVisible();

    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText('Weekly Wrap')).toBeVisible();
  });

  test('/rooms/room-1 logged out -> login -> join screen (axe & 375px overflow clean) -> Join -> F5 -> Back preserves chat with one join POST', async ({
    page,
  }) => {
    let joinPostCount = 0;
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().endsWith('/api/rooms/room-1/join')) {
        joinPostCount += 1;
      }
    });

    // Logged out visiting /rooms/room-1 redirects to /login
    await page.goto('/rooms/room-1');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText('Welcome back')).toBeVisible();

    // Log in -> lands on /rooms/room-1 join screen
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByPlaceholder('Minimum 8 characters').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();

    // the id in the URL is replaced by the slug once the preview is read
    await expect(page).toHaveURL(/\/rooms\/dsa-graph-sprint$/);
    await expect(page.getByRole('button', { name: /^Join room$/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Back to rooms/i })).toBeVisible();
    expect(joinPostCount).toBe(0);

    // Accessibility check on join screen (desktop)
    const axeDesktop = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(axeDesktop.violations).toEqual([]);

    // No horizontal overflow at 375px mobile viewport
    await page.setViewportSize({ width: 375, height: 812 });
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
    const axeMobile = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(axeMobile.violations).toEqual([]);

    // Back to desktop viewport and click Join room
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: /^Join room$/i }).click();
    await expect(page.getByText('Live Chat')).toBeVisible();
    expect(joinPostCount).toBe(1);

    // Send a chat message, visit Dashboard, press Back -> message still there, still 1 join POST
    const chatInput = page.getByPlaceholder('Send a message...');
    await chatInput.fill('Router Back check!');
    await chatInput.press('Enter');
    await expect(page.getByText('Router Back check!')).toBeVisible();

    await page.locator('button', { hasText: 'Dashboard' }).first().click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText('Weekly Wrap')).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/rooms\/dsa-graph-sprint$/);
    await expect(page.getByText('Router Back check!')).toBeVisible();
    expect(joinPostCount).toBe(1);

    // F5 in the room shows the join screen again without auto-joining
    await page.reload();
    await expect(page).toHaveURL(/\/rooms\/dsa-graph-sprint$/);
    await expect(page.getByRole('button', { name: /^Join room$/i })).toBeVisible();
    expect(joinPostCount).toBe(1);
  });
});
