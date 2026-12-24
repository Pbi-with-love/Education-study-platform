import { expect, test } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

async function settleAnimations(page: import('@playwright/test').Page) {
  await page.waitForTimeout(900);
}

test.describe('Frontend E2E characterization flows', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('landing -> login -> explore -> dashboard -> profile', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText(/THE NEXUS OF/i)).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('01-landing.png');

    // Go to Login
    await page.getByRole('button', { name: /^Login$/i }).click();
    await expect(page.getByText('Welcome back')).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('02-login.png');

    // Submit login -> Explore
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByPlaceholder('Minimum 8 characters').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();

    await expect(page.getByText('Explore the Network')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('03-explore.png');

    // Sidebar -> Dashboard
    await page.locator('button', { hasText: 'Dashboard' }).first().click();
    await expect(page.getByText('Weekly Wrap')).toBeVisible();
    await expect(page.getByText('Study Velocity')).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('04-dashboard.png');

    // Sidebar -> Profile
    await page.locator('button', { hasText: 'Profile' }).first().click();
    await expect(page.getByText('Edit Neural Profile')).toBeVisible();
    await expect(page.getByText('Focus Master')).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('05-profile.png', {
      mask: [page.locator('text=/\\d+[hd] ago|just now/')],
    });
  });

  test('study lobby -> join room -> chat round-trip -> pomodoro start -> leave', async ({
    page,
  }) => {
    await page.goto('/');
    await page.addStyleTag({ content: 'video { height: 280px !important; }' });
    await page.getByRole('button', { name: /^Login$/i }).click();
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByPlaceholder('Minimum 8 characters').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await expect(page.getByText('Explore the Network')).toBeVisible();

    // Navigate to Study Room lobby
    await page.locator('button', { hasText: 'Study Room' }).first().click();
    await expect(page.getByText('Create a new room')).toBeVisible();
    await expect(page.getByText('DSA - Graph Sprint').last()).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('06-study-lobby.png');

    // Join public room
    await page.getByRole('button', { name: /^Join room$/i }).click();
    await expect(page.getByText('Live Chat')).toBeVisible();
    await expect(page.getByText('Maya Chen').first()).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('07-study-room.png', {
      mask: [page.locator('video')],
    });

    // Chat round-trip through fake socket
    const chatInput = page.getByPlaceholder('Send a message...');
    await chatInput.fill('Hello from E2E!');
    await chatInput.press('Enter');
    await expect(page.getByText('Hello from E2E!')).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('08-study-chat.png', {
      mask: [page.locator('video')],
    });

    // Start Pomodoro as host
    await page.getByTitle('Start Pomodoro').click();
    await page.getByRole('menuitem', { name: /Focus \(25m\)/i }).click();
    await expect(page.locator('.font-mono').first()).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('09-study-pomodoro.png', {
      mask: [page.locator('video'), page.locator('.font-mono'), page.locator('text=/left/')],
    });

    // Leave -> quiz modal -> Skip -> back to lobby
    await page.getByRole('button', { name: /^Leave$/i }).click();
    await expect(page.getByText('Quick Post-Session Check')).toBeVisible();
    await page.getByRole('button', { name: /^Skip$/i }).click();
    await expect(page.getByText('Create a new room')).toBeVisible();
    await settleAnimations(page);
    await expect(page).toHaveScreenshot('10-study-after-leave.png');
  });
});
