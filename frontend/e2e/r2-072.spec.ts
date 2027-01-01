import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { joinFromLobby, leaveRoomButton } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

async function assertClean(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth - window.innerWidth;
  });
  expect(overflow, `${label}: horizontal overflow ${overflow}px`).toBeLessThanOrEqual(1);

  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .exclude('video')
    .analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`),
    `${label}: axe violations`,
  ).toEqual([]);
}

async function loginAndEnterRoom(page: Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();

  await page.goto('/rooms');
  await expect(page.getByText('DSA - Graph Sprint')).toBeVisible();
  await joinFromLobby(page);
  await expect(leaveRoomButton(page)).toBeVisible();
}

test.describe('Spec 072: Exam sprint timers', () => {
  test('desktop 1440x900 keyboard menu flow, 50m and 90m focus blocks, pause/resume/cancel, and restart', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    await installFakeSocketIo(page, { timer: null });

    await loginAndEnterRoom(page);

    const trigger = page.getByRole('button', { name: 'Start Pomodoro' });
    await expect(trigger).toBeVisible();

    // Open by keyboard, verify all 5 choices and viewport fit, Escape returns focus
    await trigger.focus();
    await page.keyboard.press('ArrowDown');

    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const items = page.getByRole('menuitem');
    await expect(items).toHaveText([
      'Focus (25m)',
      'Short break (5m)',
      'Long break (15m)',
      'Study sprint (50m)',
      'Exam sprint (90m)',
    ]);

    const menuBox = await menu.boundingBox();
    expect(menuBox).not.toBeNull();
    expect(menuBox!.x).toBeGreaterThanOrEqual(0);
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(1440);
    expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(900);
    await assertClean(page, '1440 timer menu open');

    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();

    // Pick Study sprint (50m) via keyboard
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Home');
    await expect(menu.getByRole('menuitem', { name: 'Focus (25m)', exact: true })).toBeFocused();
    for (const name of ['Short break (5m)', 'Long break (15m)', 'Study sprint (50m)']) {
      await page.keyboard.press('ArrowDown');
      await expect(menu.getByRole('menuitem', { name, exact: true })).toBeFocused();
    }
    await page.keyboard.press('Enter');

    await expect(page.getByText(/50:00|49:59/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pause Pomodoro' })).toBeVisible();

    // Pause, resume, cancel
    await page.getByRole('button', { name: 'Pause Pomodoro' }).click();
    await expect(page.getByRole('button', { name: 'Resume Pomodoro' })).toBeVisible();
    await page.getByRole('button', { name: 'Resume Pomodoro' }).click();
    await expect(page.getByRole('button', { name: 'Pause Pomodoro' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel Pomodoro' }).click();

    // Start Exam sprint (90m) after cancel
    await expect(trigger).toBeVisible();
    await trigger.click();
    await page.getByRole('menuitem', { name: 'Exam sprint (90m)' }).click();
    await expect(page.getByText(/90:00|89:59/).first()).toBeVisible();
    await assertClean(page, '1440 exam sprint 90m running');

    // Cancel and verify break option still works
    await page.getByRole('button', { name: 'Cancel Pomodoro' }).click();
    await expect(trigger).toBeVisible();
    await trigger.click();
    await page.getByRole('menuitem', { name: 'Short break (5m)' }).click();
    await expect(page.getByText(/05:00|04:59/).first()).toBeVisible();
  });

  test('mobile 375x812 touch targets, no menu clipping, and readable 90m countdown', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installMockApi(page);
    await installFakeSocketIo(page, { timer: null });

    await loginAndEnterRoom(page);

    const trigger = page.getByRole('button', { name: 'Start Pomodoro' });
    await trigger.click();

    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const menuBox = await menu.boundingBox();
    expect(menuBox).not.toBeNull();
    expect(menuBox!.x).toBeGreaterThanOrEqual(0);
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(375);
    expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(812);

    const items = page.getByRole('menuitem');
    await expect(items).toHaveCount(5);
    for (let i = 0; i < 5; i++) {
      const box = await items.nth(i).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await assertClean(page, '375 timer menu open');

    await page.getByRole('menuitem', { name: 'Exam sprint (90m)' }).click();
    await expect(page.getByText(/90:00|89:59/).first()).toBeVisible();
    await assertClean(page, '375 exam sprint 90m running');

    await page.getByRole('button', { name: 'Pause Pomodoro' }).click();
    await expect(page.getByRole('button', { name: 'Resume Pomodoro' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel Pomodoro' }).click();
    await expect(trigger).toBeVisible();
  });

  test('viewer at 1024x768 sees confirmed long timer without start or control buttons', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await installMockApi(page);
    await installFakeSocketIo(page, {
      isLurker: true,
      controllerUserId: 'user-2',
      timer: {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + 90 * 60 * 1000,
        remainingMs: null,
      },
    });

    await loginAndEnterRoom(page);
    await expect(page.getByText(/90:00|89:59/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start Pomodoro' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Pause Pomodoro' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Resume Pomodoro' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cancel Pomodoro' })).toHaveCount(0);
    await assertClean(page, '1024 viewer with 90m timer');
  });
});
