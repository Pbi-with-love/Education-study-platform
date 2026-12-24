import { expect, test, type Page } from '@playwright/test';
import { fixtureJoinResponse } from '../tests/helpers/fixtures';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const DESKTOP = { width: 1440, height: 900 };

async function loginToExplore(page: Page) {
  await page.setViewportSize(DESKTOP);
  await page.goto('/');
  await page.getByRole('button', { name: /^Login$/i }).click();
  await expect(page.getByText('Welcome back')).toBeVisible();
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByPlaceholder('Minimum 8 characters').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
}

test.describe('Spec 021 review fixes: stacked toasts and same look', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('two achievement unlocks in a row are both fully visible without overlapping boxes', async ({
    page,
  }) => {
    let joinCount = 0;
    await page.route('http://127.0.0.1:4999/api/rooms/room-1/join', (route) => {
      joinCount += 1;
      const unlockedAchievement =
        joinCount === 1
          ? {
              code: 'FIRST_ROOM',
              name: 'First Room',
              description: 'Joined your first study room.',
              rarity: 'common',
            }
          : {
              code: 'FOCUS_MASTER',
              name: 'Focus Master',
              description: 'Completed a second focus entry.',
              rarity: 'rare',
            };
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': 'http://127.0.0.1:3100',
          'access-control-allow-credentials': 'true',
        },
        body: JSON.stringify({
          ...fixtureJoinResponse,
          unlockedAchievement,
        }),
      });
    });

    await loginToExplore(page);
    await page.locator('button', { hasText: 'Study Room' }).first().click();
    await expect(page.getByText('Create a new room')).toBeVisible();

    // First unlock
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByText('First Room')).toBeVisible();

    // Leave via Skip and rejoin for second unlock
    await page.getByRole('button', { name: /^Leave$/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /^Skip$/i }).click();
    await expect(page.getByText('Create a new room')).toBeVisible();

    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByText('Focus Master')).toBeVisible();
    await expect(page.getByText('First Room')).toBeVisible();

    const toasts = page.locator('[data-sonner-toast]');
    await expect(toasts).toHaveCount(2);
    // Allow layout transform to settle
    await page.waitForTimeout(300);

    const box0 = await toasts.nth(0).boundingBox();
    const box1 = await toasts.nth(1).boundingBox();
    expect(box0).not.toBeNull();
    expect(box1).not.toBeNull();
    expect(box0!.height).toBeGreaterThan(20);
    expect(box1!.height).toBeGreaterThan(20);

    const nonOverlapping =
      box0!.y + box0!.height <= box1!.y + 1 || box1!.y + box1!.height <= box0!.y + 1;
    expect(
      nonOverlapping,
      `Toast boxes overlap: box0=${JSON.stringify(box0)}, box1=${JSON.stringify(box1)}`,
    ).toBe(true);
  });

  test('EditProfileModal enters with a fade animation', async ({ page }) => {
    await loginToExplore(page);
    await page.locator('button', { hasText: 'Profile' }).first().click();
    await expect(page.getByRole('button', { name: /Edit Neural Profile/i })).toBeVisible();

    await page.getByRole('button', { name: /Edit Neural Profile/i }).click();
    const dialog = page.getByRole('dialog', { name: /Edit Neural Profile/i });
    await expect(dialog).toBeVisible();

    const fadeInfo = await dialog.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return {
        animationName: style.animationName,
        enterOpacity: style.getPropertyValue('--tw-enter-opacity').trim(),
      };
    });
    expect(fadeInfo.animationName).not.toBe('none');
    expect(fadeInfo.enterOpacity).toBe('0');
  });

  test('Topbar search and chat input placeholders match 50% old look, and Start Pomodoro button is 37x37', async ({
    page,
  }) => {
    await loginToExplore(page);

    const topbarPlaceholder = await page
      .locator('#topbar-search')
      .evaluate((el) => window.getComputedStyle(el, '::placeholder').color);
    expect(topbarPlaceholder).not.toContain('0.3)');
    expect(topbarPlaceholder).toContain('0.5)');

    await page.locator('button', { hasText: 'Study Room' }).first().click();
    await expect(page.getByText('Create a new room')).toBeVisible();
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByText('Live Chat')).toBeVisible();

    const chatPlaceholder = await page
      .locator('#room-chat-input')
      .evaluate((el) => window.getComputedStyle(el, '::placeholder').color);
    expect(chatPlaceholder).not.toContain('0.3)');
    expect(chatPlaceholder).toContain('0.5)');

    const pomoBox = await page.getByTitle('Start Pomodoro').boundingBox();
    expect(pomoBox).not.toBeNull();
    expect(Math.round(pomoBox!.width)).toBe(37);
    expect(Math.round(pomoBox!.height)).toBe(37);
  });
});
