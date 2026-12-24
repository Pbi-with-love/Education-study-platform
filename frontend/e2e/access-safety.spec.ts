import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const SCREENSHOT_DIR = path.resolve(process.cwd(), '../artifacts/screenshots/029');

async function checkClean(page: Page) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

  const axe = await new AxeBuilder({ page })
    .withTags(WCAG_TAGS)
    .exclude('video')
    .analyze();
  expect(axe.violations).toEqual([]);
}

async function loginToLobby(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign In|Log In/i }).click();
  await expect(page).toHaveURL(/\/explore/);
  await page.goto('/rooms');
  await expect(page.getByLabel(/Room title/i)).toBeVisible();
}

test.describe('Spec 029: room access, invites, roles, delete and report', () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  for (const width of [1440, 1024, 375] as const) {
    const height = width === 375 ? 812 : width === 1024 ? 768 : 900;

    test(`full access and safety flow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await installMockApi(page);
      await installFakeSocketIo(page);

      await loginToLobby(page);
      await checkClean(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `lobby-${width}.png`) });

      // Create private room -> enters room and auto-opens Invite dialog
      await page.getByLabel(/Room title/i).fill('Private Graph Sprint');
      await page.getByLabel(/^Private/i).check();
      await page.getByRole('button', { name: /Create room and enter/i }).click();

      const inviteDialog = page.getByRole('dialog', { name: 'Invite people' });
      await expect(inviteDialog).toBeVisible();
      await inviteDialog.getByRole('button', { name: 'Create invite link' }).click();
      await expect(inviteDialog.getByRole('button', { name: 'Withdraw' })).toBeVisible();

      await checkClean(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `invite-${width}.png`) });

      // Close with Escape
      await page.keyboard.press('Escape');
      await expect(inviteDialog).not.toBeVisible();

      // Check header height at 1440 and 1024
      if (width >= 1024) {
        const headerHeight = await page.evaluate(() => {
          const leaveBtn = Array.from(document.querySelectorAll('button')).find(
            (b) => b.textContent?.trim() === 'Leave',
          );
          const header = leaveBtn?.closest('.border-b')?.parentElement;
          return header ? header.getBoundingClientRect().height : 0;
        });
        expect(headerHeight).toBeGreaterThan(0);
        expect(headerHeight).toBeLessThanOrEqual(136);
      }

      // Open Manage room (directly at 1440, via Room menu below 1280)
      if (width >= 1280) {
        await page.getByRole('button', { name: 'Manage room' }).click();
      } else {
        await page.getByRole('button', { name: 'Room menu' }).click();
        await page.getByRole('menuitem', { name: 'Manage room' }).click();
      }

      const manageDialog = page.getByRole('dialog', { name: 'Manage room' });
      await expect(manageDialog).toBeVisible();
      await expect(manageDialog.getByText('Banned Learner')).toBeVisible();

      await manageDialog.getByRole('tab', { name: 'Reports' }).click();
      await expect(
        manageDialog.getByText('Anonymous question. The person who asked is not shown.'),
      ).toBeVisible();

      await checkClean(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `manage-${width}.png`) });

      await page.keyboard.press('Escape');
      await expect(manageDialog).not.toBeVisible();

      // Open Report dialog on a chat message
      if (width < 1024) {
        await page.getByRole('button', { name: /^Chat$/i }).click();
      }
      const msgMenu = page.getByRole('button', { name: /Actions for message from/i }).first();
      await msgMenu.click();
      await page.getByRole('menuitem', { name: 'Report' }).click();

      const reportDialog = page.getByRole('dialog', { name: 'Report this message' });
      await expect(reportDialog).toBeVisible();
      await checkClean(page);
      if (width !== 1024) {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `report-${width}.png`) });
      }
      await page.keyboard.press('Escape');
      await expect(reportDialog).not.toBeVisible();
    });
  }
});
