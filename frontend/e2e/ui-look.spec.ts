import { expect, test, type Page } from '@playwright/test';
import { fixtureJoinResponse } from '../tests/helpers/fixtures';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const DESKTOP = { width: 1440, height: 900 };

async function settleAnimations(page: Page) {
  await page.waitForTimeout(500);
}

async function loginToExplore(page: Page) {
  await page.setViewportSize(DESKTOP);
  await page.goto('/');
  await page.addStyleTag({ content: 'video { height: 280px !important; }' });
  await page.getByRole('button', { name: /^Login$/i }).click();
  await expect(page.getByText('Welcome back')).toBeVisible();
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByPlaceholder('Minimum 8 characters').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
}

test.describe('UI visual baselines (Spec 021)', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('edit-profile dialog baseline', async ({ page }) => {
    await loginToExplore(page);
    await page.locator('button', { hasText: 'Profile' }).first().click();
    await expect(page.getByRole('button', { name: /Edit Neural Profile/i })).toBeVisible();
    await expect(page.getByText('Explore the Network')).toHaveCount(0);
    await expect(page.locator('[role="main"] > div:not(.hidden)').first()).toHaveCSS('opacity', '1');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.getByRole('button', { name: /Edit Neural Profile/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('edit-profile.png', {
      fullPage: true,
      mask: [page.locator('text=/\\d+[hd] ago|just now/')],
    });
  });

  test('pomodoro-menu baseline', async ({ page }) => {
    await loginToExplore(page);
    await page.locator('button', { hasText: 'Study Room' }).first().click();
    await expect(page.getByText('Create a new room')).toBeVisible();
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByText('Live Chat')).toBeVisible();

    await page.getByTitle('Start Pomodoro').click();
    await expect(page.getByText('Focus (25m)')).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('pomodoro-menu.png', {
      fullPage: true,
      mask: [page.locator('video')],
    });
  });

  test('quiz dialog baseline', async ({ page }) => {
    await loginToExplore(page);
    await page.locator('button', { hasText: 'Study Room' }).first().click();
    await expect(page.getByText('Create a new room')).toBeVisible();
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByText('Live Chat')).toBeVisible();

    await page.getByRole('button', { name: /^Leave$/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('quiz.png', {
      fullPage: true,
      mask: [page.locator('video')],
    });
  });

  test('achievement-toast baseline', async ({ page }) => {
    await page.route('http://127.0.0.1:4999/api/rooms/room-1/join', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': 'http://127.0.0.1:3100',
          'access-control-allow-credentials': 'true',
        },
        body: JSON.stringify({
          ...fixtureJoinResponse,
          unlockedAchievement: {
            code: 'FIRST_ROOM',
            name: 'First Room',
            description: 'Joined your first study room.',
            rarity: 'common',
          },
        }),
      }),
    );

    await loginToExplore(page);
    await page.locator('button', { hasText: 'Study Room' }).first().click();
    await expect(page.getByText('Create a new room')).toBeVisible();
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByText('Live Chat')).toBeVisible();
    await expect(page.getByText('Achievement unlocked')).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('achievement-toast.png', {
      fullPage: true,
      mask: [page.locator('video')],
    });
  });
});
