import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function assertClean(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, `${label}: horizontal overflow ${overflow}px`).toBeLessThanOrEqual(1);

  const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`),
    `${label}: axe violations`,
  ).toEqual([]);
}

async function loginToExplore(page: Page) {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();
}

test.describe('Spec 077: Quick study on Explore', () => {
  test('1440x900 keyboard duration select, start, collapse, search, pause/resume, end, and no shared timer action', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    const sockets = await installFakeSocketIo(page);
    const roomMutationRequests: string[] = [];
    page.on('request', (req) => {
      if (req.method() !== 'GET' && /\/api\/rooms(\/|$|\?)/.test(req.url())) {
        roomMutationRequests.push(`${req.method()} ${req.url()}`);
      }
    });

    await loginToExplore(page);

    const trigger = page.getByRole('button', { name: /Quick study/i });
    await expect(trigger).toBeVisible();

    // Open by keyboard
    await trigger.focus();
    await page.keyboard.press('Enter');

    const dialog = page.getByRole('dialog', { name: /Quick study/i });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/solo/i)).toBeVisible();
    await assertClean(page, '1440 quick study dialog open');

    // Choose 50 min via keyboard
    const fiftyBtn = dialog.getByRole('button', { name: /50 min/i });
    await fiftyBtn.focus();
    await page.keyboard.press('Enter');
    await expect(fiftyBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByText('50:00')).toBeVisible();

    // Start explicitly
    await dialog.getByRole('button', { name: /^Start$/i }).click();
    await expect(dialog.getByRole('button', { name: /25 min/i })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: /90 min/i })).toBeDisabled();

    // Collapse via Escape -> focus returns to trigger, remaining time visible
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(trigger).toContainText(/50:00|49:5\d/);

    // Search on Explore while timer keeps running
    const searchInput = page.getByPlaceholder('Search topics or rooms...');
    await searchInput.fill('Graph');
    await expect(page).toHaveURL(/q=Graph/);
    await expect(trigger).toContainText(/50:00|49:5\d/);

    // Reopen, pause, resume, end
    await trigger.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /^Pause$/i }).click();
    await expect(dialog.getByRole('button', { name: /^Resume$/i })).toBeVisible();
    await dialog.getByRole('button', { name: /^Resume$/i }).click();
    await expect(dialog.getByRole('button', { name: /^Pause$/i })).toBeVisible();
    await dialog.getByRole('button', { name: /^End$/i }).click();
    await expect(dialog.getByRole('button', { name: /^Start$/i })).toBeVisible();
    await assertClean(page, '1440 quick study reset');

    // Confirm Quick study never opened a room socket, joined a room, or sent room mutations
    expect(sockets.getJoinCount()).toBe(0);
    expect(sockets.getConnectionCount('room')).toBe(0);
    expect(roomMutationRequests).toEqual([]);
  });

  test('natural completion with controlled clock, accessible status, restart, and leave/return reset', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.clock.install({ time: new Date('2026-12-27T10:00:00.000Z') });
    await installMockApi(page);
    await installFakeSocketIo(page);

    await loginToExplore(page);

    const trigger = page.getByRole('button', { name: /Quick study/i });
    await trigger.click();

    const dialog = page.getByRole('dialog', { name: /Quick study/i });
    await dialog.getByRole('button', { name: /^Start$/i }).click();

    // Fast-forward past 25 minutes
    await page.clock.fastForward(25 * 60_000 + 1_000);
    await expect(dialog.getByText('00:00')).toBeVisible();
    await expect(page.getByRole('status')).toContainText(/complete|finished/i);
    await expect(dialog.getByRole('button', { name: /Start again/i })).toBeVisible();
    await assertClean(page, '1024 quick study finished');

    // Start again, collapse, leave Explore, and return -> timer is reset
    await dialog.getByRole('button', { name: /Start again/i }).click();
    await page.keyboard.press('Escape');
    await expect(trigger).toContainText(/25:00|24:5\d/);

    await page.getByRole('button', { name: /Dashboard/i }).first().click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.getByRole('button', { name: /Explore/i }).first().click();
    await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Quick study/i })).not.toContainText(/\d{2}:\d{2}/);
  });

  test('375x812 touch targets >= 44px, no horizontal overflow, and room discovery remains usable', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installMockApi(page);
    await installFakeSocketIo(page);

    await loginToExplore(page);

    const trigger = page.getByRole('button', { name: /Quick study/i });
    await expect(trigger).toBeVisible();
    const triggerBox = await trigger.boundingBox();
    expect(triggerBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(triggerBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    await assertClean(page, '375 explore with quick study trigger');

    await trigger.click();
    const dialog = page.getByRole('dialog', { name: /Quick study/i });
    await expect(dialog).toBeVisible();

    for (const label of [/25 min/i, /50 min/i, /90 min/i, /^Start$/i, /^Close$/i]) {
      const box = await dialog.getByRole('button', { name: label }).boundingBox();
      expect(box?.height ?? 0, `375 target ${label} height`).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0, `375 target ${label} width`).toBeGreaterThanOrEqual(44);
    }
    await assertClean(page, '375 quick study dialog open');

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Room discovery still works
    await page.getByRole('button', { name: /View room DSA - Graph Sprint/i }).click();
    await expect(page).toHaveURL(/\/rooms\/dsa-graph-sprint/);
  });
});
