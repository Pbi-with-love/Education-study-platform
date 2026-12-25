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

async function loginTo(page: Page, targetPath: string) {
  await page.goto(targetPath);
  await page.getByLabel('Email').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign In|Log In/i }).click();
}

test.describe('Spec 029 review round 1: full flows, keyboard, axe and screenshots', () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  for (const width of [1440, 1024, 375] as const) {
    const height = width === 375 ? 812 : width === 1024 ? 768 : 900;

    test(`review screenshots and keyboard/axe checks at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await installMockApi(page);
      const socket = await installFakeSocketIo(page);

      // 1. Enter by invite link (logged out -> login -> preview -> join)
      await loginTo(page, '/rooms/dsa-graph-sprint?invite=code-1');
      await expect(page.getByRole('button', { name: /^Join room$/i })).toBeVisible();
      await page.getByRole('button', { name: /^Join room$/i }).click();
      await expect(page.getByRole('button', { name: 'Leave' })).toBeVisible();
      await expect(page).toHaveURL(/\/rooms\/dsa-graph-sprint$/);

      // Kick user to verify lobby message at the top
      socket.emit('member:removed', { roomId: 'room-1', userId: 'user-1', reason: 'kicked' });
      await expect(
        page.getByText('You were removed from this room. You can join it again.'),
      ).toBeVisible();
      await checkClean(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `lobby-notice-${width}.png`) });

      // 2. Create private room -> Invite dialog auto-opens -> create link -> screenshot
      await page.getByLabel(/Room title/i).fill('Private Graph Sprint');
      await page.getByLabel(/^Private/i).check();
      await page.getByRole('button', { name: /Create room and enter/i }).click();

      const inviteDialog = page.getByRole('dialog', { name: 'Invite people' });
      await expect(inviteDialog).toBeVisible();
      await inviteDialog.getByRole('button', { name: 'Create invite link' }).click();
      await expect(inviteDialog.getByRole('button', { name: 'Withdraw' })).toBeVisible();
      await checkClean(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `invite-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect(inviteDialog).not.toBeVisible();

      // 3. Member menu -> role change -> ban confirm (axe on menu and confirm) -> screenshot
      if (width < 1024) {
        await page.getByRole('button', { name: /^People$/i }).click();
      }
      const memberBtn = page.getByRole('button', { name: 'Actions for Maya Chen' });
      await memberBtn.click();
      await expect(page.getByRole('menuitem', { name: 'Make moderator' })).toBeVisible();
      await checkClean(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `member-menu-${width}.png`) });

      await page.getByRole('menuitem', { name: 'Make moderator' }).click();
      await memberBtn.click();
      await page.getByRole('menuitem', { name: 'Ban' }).click();
      const banConfirm = page.getByRole('dialog', { name: 'Ban Maya Chen?' });
      await expect(banConfirm).toBeVisible();
      await checkClean(page);
      await banConfirm.getByRole('button', { name: 'Ban' }).click();
      await expect(banConfirm).not.toBeVisible();

      // 4. Manage room: all three tabs (Banned, Moderators, Reports) + Unban
      if (width >= 1280) {
        await page.getByRole('button', { name: 'Manage room' }).click();
      } else {
        await page.getByRole('button', { name: 'Room menu' }).click();
        await page.getByRole('menuitem', { name: 'Manage room' }).click();
      }
      const manage = page.getByRole('dialog', { name: 'Manage room' });
      await expect(manage).toBeVisible();
      await expect(manage.getByText('Banned Learner')).toBeVisible();
      await checkClean(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `manage-banned-${width}.png`) });

      await manage.getByRole('tab', { name: 'Moderators' }).click();
      await expect(manage.getByText('Maya Chen')).toBeVisible();
      await checkClean(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `manage-moderators-${width}.png`) });

      await manage.getByRole('tab', { name: 'Reports' }).click();
      await expect(
        manage.getByText('Anonymous question. The person who asked is not shown.'),
      ).toBeVisible();
      await checkClean(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `manage-reports-${width}.png`) });

      // Unban from Banned tab
      await manage.getByRole('tab', { name: 'Banned' }).click();
      await manage.getByRole('button', { name: 'Unban' }).click();
      await expect(manage.getByText('Nobody is banned.')).toBeVisible();

      await page.keyboard.press('Escape');
      await expect(manage).not.toBeVisible();

      // 5. Report dialog & Delete message
      if (width < 1024) {
        await page.getByRole('button', { name: /^Chat$/i }).click();
      }
      const msgMenu = page.getByRole('button', { name: /Actions for message from/i }).first();
      await msgMenu.click();
      await page.getByRole('menuitem', { name: 'Report' }).click();
      const reportDialog = page.getByRole('dialog', { name: 'Report this message' });
      await expect(reportDialog).toBeVisible();
      await checkClean(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `report-${width}.png`) });
      await reportDialog.getByLabel('Spam').check();
      await reportDialog.getByRole('button', { name: 'Send report' }).click();
      await expect(reportDialog).not.toBeVisible();

      // Delete message by keyboard/confirm
      await msgMenu.click();
      await page.getByRole('menuitem', { name: 'Delete' }).click();
      const delConfirm = page.getByRole('dialog', { name: 'Delete this message for everyone?' });
      await expect(delConfirm).toBeVisible();
      await checkClean(page);
      await delConfirm.getByRole('button', { name: 'Delete' }).click();
      await expect(delConfirm).not.toBeVisible();
    });
  }
});
