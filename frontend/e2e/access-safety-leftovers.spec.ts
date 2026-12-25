import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const SCREENSHOT_DIR = path.resolve(process.cwd(), '../artifacts/screenshots/029');

test.describe('Spec 029 leftovers: keyboard flow, 375 dialog overflow, second person by link, look shots', () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  test('keyboard menu/confirm/close, second person enters by link, and 1024/1440 screenshots', async ({
    browser,
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installMockApi(page);
    await installFakeSocketIo(page);

    // Host logs in and creates private room
    await page.goto('/login');
    await page.getByLabel('Email').fill('alex@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign In|Log In/i }).click();
    await expect(page).toHaveURL(/\/explore/);
    await page.goto('/rooms');

    await page.getByLabel(/Room title/i).fill('Private Graph Sprint');
    await page.getByLabel(/^Private/i).check();
    await page.getByRole('button', { name: /Create room and enter/i }).click();

    const inviteDialog = page.getByRole('dialog', { name: 'Invite people' });
    await expect(inviteDialog).toBeVisible();
    await inviteDialog.getByRole('button', { name: 'Create invite link' }).click();
    const inviteInput = inviteDialog.locator('input[readonly]').first();
    await expect(inviteInput).toHaveValue(/\?invite=code-1$/);
    const inviteUrl = await inviteInput.inputValue();

    // Close Invite by keyboard (Escape)
    await page.keyboard.press('Escape');
    await expect(inviteDialog).not.toBeVisible();

    // Screenshot at 1024 showing People list with gap-2 ("Maya Chen" not cut)
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'people-1024.png') });

    // Open Member menu, pick Ban, and close confirm using keyboard only
    const memberBtn = page.getByRole('button', { name: 'Actions for Maya Chen' });
    await memberBtn.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Make moderator' })).toBeVisible();
    // Move down to Ban (focus starts on menu container -> Make moderator -> Remove from room -> Ban)
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Ban' })).toBeFocused();
    await page.keyboard.press('Enter');

    const banConfirm = page.getByRole('dialog', { name: 'Ban Maya Chen?' });
    await expect(banConfirm).toBeVisible();
    // Cancel is focused by default -> press Enter to close via keyboard
    await page.keyboard.press('Enter');
    await expect(banConfirm).not.toBeVisible();
    await expect(memberBtn).toBeFocused();

    // Send own message at 1440px and capture chat-own-1440.png (reactions next to bubble)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('#room-chat-input').fill('Own message check');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText('Own message check')).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'chat-own-1440.png') });

    // Second person really enters by the created invite link in a separate browser context
    const secondContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const secondPage = await secondContext.newPage();
    await installMockApi(secondPage);
    await installFakeSocketIo(secondPage);

    await secondPage.goto(inviteUrl);
    await secondPage.getByLabel('Email').fill('maya@example.com');
    await secondPage.getByLabel('Password').fill('password123');
    await secondPage.getByRole('button', { name: /Sign In|Log In/i }).click();

    await expect(secondPage.getByRole('button', { name: /^Join room$/i })).toBeVisible();
    await secondPage.getByRole('button', { name: /^Join room$/i }).click();
    await expect(secondPage.getByRole('button', { name: 'Leave' })).toBeVisible();
    await expect(secondPage).toHaveURL(/\/rooms\/dsa-graph-sprint$/);
    await secondContext.close();
  });

  test('Manage room dialog itself does not overflow horizontally at 375px on any tab', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installMockApi(page);
    await installFakeSocketIo(page);

    await page.goto('/login');
    await page.getByLabel('Email').fill('alex@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign In|Log In/i }).click();
    await expect(page).toHaveURL(/\/explore/);
    await page.goto('/rooms/dsa-graph-sprint');
    await page.getByRole('button', { name: /^Join room$/i }).click();
    await expect(page.getByRole('button', { name: 'Leave' })).toBeVisible();

    await page.getByRole('button', { name: 'Room menu' }).click();
    await page.getByRole('menuitem', { name: 'Manage room' }).click();
    const manage = page.getByRole('dialog', { name: 'Manage room' });
    await expect(manage).toBeVisible();

    for (const tabName of ['Banned', 'Moderators', 'Reports'] as const) {
      await manage.getByRole('tab', { name: tabName }).click();
      const box = await manage.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
      expect(box.scrollWidth, `${tabName} tab overflowed dialog`).toBeLessThanOrEqual(
        box.clientWidth,
      );
    }
  });
});
