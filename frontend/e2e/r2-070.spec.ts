import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { joinFromLobby, leaveRoomButton, roomMoreButton } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { fixtureUser } from '../tests/helpers/fixtures';

async function assertClean(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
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

test.describe('Spec 070: Collapsible people sidebar on desktop', () => {
  test('desktop 1440x900: keyboard toggle reclaims video width, preserves drafts, works with right rail and Set goals', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    const socket = await installFakeSocketIo(page, {
      controllerUserId: fixtureUser.id,
      goals: [],
    });

    await loginAndEnterRoom(page);

    const peoplePanel = page.locator('#room-people-panel');
    const videoSection = page.locator('section[aria-label="Room video and insights"]');
    const hideBtn = page.getByRole('button', { name: /^Hide people$/i });

    await expect(peoplePanel).toBeVisible();
    await expect(hideBtn).toBeVisible();
    await expect(hideBtn).toHaveAttribute('aria-expanded', 'true');
    await expect(hideBtn).toHaveAttribute('aria-controls', 'room-people-panel');

    const initialVideoBox = await videoSection.boundingBox();
    expect(initialVideoBox?.width ?? 0).toBeGreaterThan(0);

    // Create unsaved drafts in goals and presence editor
    await page.getByRole('button', { name: /^Set goals$/i }).click();
    await page.getByLabel(/^Goal 1$/i).fill('Finish Dijkstra proof');
    await page.getByRole('button', { name: /^Add activity$/i }).click();
    await page.getByLabel(/^Custom activity$/i).fill('Reading chapter 6');

    // Collapse via keyboard
    await hideBtn.focus();
    await page.keyboard.press('Enter');

    const showBtn = page.getByRole('button', { name: /^Show people$/i });
    await expect(peoplePanel).toBeHidden();
    await expect(showBtn).toBeVisible();
    await expect(showBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(showBtn).toHaveAttribute('aria-controls', 'room-people-panel');
    await expect(showBtn).toBeFocused();

    const showBtnBox = await showBtn.boundingBox();
    expect(showBtnBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(showBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    const collapsedVideoBox = await videoSection.boundingBox();
    expect((collapsedVideoBox?.width ?? 0) - (initialVideoBox?.width ?? 0)).toBeGreaterThanOrEqual(
      100,
    );

    // Call & moderation controls stay reachable
    await expect(page.getByRole('button', { name: 'Mic off', exact: true })).toBeVisible();
    const more = roomMoreButton(page);
    await more.click();
    await expect(page.getByRole('menuitem', { name: 'Manage room', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(more).toBeFocused();
    await assertClean(page, '1440 people collapsed');

    // Restore via keyboard Space and confirm drafts preserved
    await showBtn.focus();
    await page.keyboard.press('Space');
    await expect(peoplePanel).toBeVisible();
    await expect(hideBtn).toBeFocused();
    await expect(page.getByLabel(/^Goal 1$/i)).toHaveValue('Finish Dijkstra proof');
    await expect(page.getByLabel(/^Custom activity$/i)).toHaveValue('Reading chapter 6');

    // Cancel goal form so GoalStrip returns, collapse again, then click Set goals -> reveals & focuses Goal 1
    await page.getByRole('button', { name: /^Cancel$/i }).click();
    await hideBtn.click();
    await expect(peoplePanel).toBeHidden();

    await page.getByRole('button', { name: /^Set goals$/i }).click();
    await expect(peoplePanel).toBeVisible();
    await expect(page.getByLabel(/^Goal 1$/i)).toBeVisible();
    await expect(page.getByLabel(/^Goal 1$/i)).toBeFocused();

    // Fold right rail via focus timer and collapse people together
    socket.emit('pomodoro:sync', {
      roomId: 'room-1',
      cycleType: 'focus',
      status: 'running',
      endsAt: Date.now() + 25 * 60_000,
      remainingMs: 25 * 60_000,
    });
    await expect(page.getByRole('group', { name: 'Chat and questions' })).toBeVisible();
    await hideBtn.click();
    await expect(showBtn).toBeVisible();
    await expect(page.getByRole('group', { name: 'Chat and questions' })).toBeVisible();

    const bothFoldedVideoBox = await videoSection.boundingBox();
    expect(bothFoldedVideoBox?.width ?? 0).toBeGreaterThan(collapsedVideoBox?.width ?? 0);
    await assertClean(page, '1440 both rails collapsed');
  });

  test('1024x900 desktop collapse and 375x812 mobile People/Video navigation after resize', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await installMockApi(page);
    await installFakeSocketIo(page, { controllerUserId: fixtureUser.id });

    await loginAndEnterRoom(page);

    const peoplePanel = page.locator('#room-people-panel');
    const videoSection = page.locator('section[aria-label="Room video and insights"]');
    const hideBtn = page.getByRole('button', { name: /^Hide people$/i });

    await expect(peoplePanel).toBeVisible();
    const width1024Expanded = (await videoSection.boundingBox())?.width ?? 0;

    await hideBtn.focus();
    await page.keyboard.press('Enter');

    const showBtn = page.getByRole('button', { name: /^Show people$/i });
    await expect(peoplePanel).toBeHidden();
    await expect(showBtn).toBeVisible();
    await expect(showBtn).toBeFocused();

    const width1024Collapsed = (await videoSection.boundingBox())?.width ?? 0;
    expect(width1024Collapsed - width1024Expanded).toBeGreaterThanOrEqual(100);
    await assertClean(page, '1024 people collapsed');

    // Resize to mobile 375x812
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(showBtn).toBeHidden();

    const mobileNav = page.getByRole('navigation', { name: 'Study room views' });
    await expect(mobileNav).toBeVisible();

    // Tap People -> People sidebar becomes visible and usable
    await mobileNav.getByRole('button', { name: /^People$/i }).click();
    await expect(peoplePanel).toBeVisible();
    await expect(page.getByRole('button', { name: /^Actions for Maya Chen$/i })).toBeVisible();
    await assertClean(page, '375 mobile people');

    // Tap Video -> Video becomes visible and People hides
    await mobileNav.getByRole('button', { name: /^Video$/i }).click();
    await expect(videoSection).toBeVisible();
    await expect(peoplePanel).toBeHidden();
    await assertClean(page, '375 mobile video');
  });
});
