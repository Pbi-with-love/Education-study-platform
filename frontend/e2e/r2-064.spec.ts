import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { joinFromLobby } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import { fixtureUser } from '../tests/helpers/fixtures';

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
  await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
}

test.describe('Spec 064: Session plan ordering', () => {
  test('desktop 1440x900 keyboard reorder, cancel, repeat, save and verify server-confirmed order and completion', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installMockApi(page);
    await installFakeSocketIo(page, {
      goals: [
        {
          userId: fixtureUser.id,
          goals: [
            { id: 'g-1', text: 'Finish BFS', done: true },
            { id: 'g-2', text: 'Review DP', done: false },
          ],
        },
      ],
    });

    await loginAndEnterRoom(page);
    await expect(page.getByText('1 of 2 done')).toBeVisible();

    // Open editor, add a third goal, reorder with keyboard, then Cancel
    await page.getByRole('button', { name: /Edit goals/i }).click();
    await expect(
      page.getByText(/saved.*goals.*(?:shared|visible).*(?:session|room)/i),
    ).toBeVisible();
    await assertClean(page, '1440 editor open');

    await page.getByRole('button', { name: /Add goal/i }).click();
    await page.getByLabel(/Goal 3/i).fill('Practice trees');
    await expect(page.getByRole('button', { name: /Add goal/i })).toHaveCount(0);

    const move3Up = page.getByRole('button', { name: /Move goal 3 up/i });
    await move3Up.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel(/Goal 2/i)).toHaveValue('Practice trees');
    await expect(page.getByRole('button', { name: /Move goal 2 up/i })).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.getByLabel(/Goal 1/i)).toHaveValue('Practice trees');
    await expect(page.getByRole('button', { name: /Move goal 1 up/i })).toBeDisabled();
    await expect(page.getByRole('button', { name: /Move goal 1 down/i })).toBeFocused();

    await page.getByRole('button', { name: /Cancel/i }).click();
    await expect(page.getByText('1 of 2 done')).toBeVisible();
    const checkboxesAfterCancel = page.locator('aside input[type="checkbox"]');
    await expect(checkboxesAfterCancel).toHaveCount(2);
    await expect(page.getByRole('checkbox', { name: 'Finish BFS' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Review DP' })).not.toBeChecked();

    // Repeat: edit, add third, reorder with keyboard, and Save
    await page.getByRole('button', { name: /Edit goals/i }).click();
    await page.getByLabel(/Goal 2/i).fill('Review DP notes');
    await page.getByRole('button', { name: /Add goal/i }).click();
    await page.getByLabel(/Goal 3/i).fill('Practice trees');

    await page.getByRole('button', { name: /Move goal 3 up/i }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(page.getByLabel(/Goal 1/i)).toHaveValue('Practice trees');
    await expect(page.getByLabel(/Goal 2/i)).toHaveValue('Finish BFS');
    await expect(page.getByLabel(/Goal 3/i)).toHaveValue('Review DP notes');

    await page.getByRole('button', { name: /Save goals/i }).click();
    await expect(page.getByText('1 of 3 done')).toBeVisible();

    const orderedLabels = page.locator('aside ul li label');
    await expect(orderedLabels).toHaveText(['Practice trees', 'Finish BFS', 'Review DP notes']);
    await expect(page.getByRole('checkbox', { name: 'Practice trees' })).not.toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Finish BFS' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Review DP notes' })).not.toBeChecked();
    await assertClean(page, '1440 after save');
  });

  test('mobile 375x812 touch reorder and save with 44px controls and no overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await installMockApi(page);
    await installFakeSocketIo(page, {
      goals: [
        {
          userId: fixtureUser.id,
          goals: [
            { id: 'g-1', text: 'Finish BFS', done: true },
            { id: 'g-2', text: 'Review DP', done: false },
          ],
        },
      ],
    });

    await loginAndEnterRoom(page);
    await page
      .getByRole('navigation', { name: 'Study room views' })
      .getByRole('button', { name: /People/i })
      .click();
    await page.getByRole('button', { name: /Edit goals/i }).click();

    const move2Up = page.getByRole('button', { name: /Move goal 2 up/i });
    const box = await move2Up.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await assertClean(page, '375 editor open');

    await move2Up.click();
    await page.getByRole('button', { name: /Save goals/i }).click();

    await expect(page.getByText('1 of 2 done')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Review DP' })).not.toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Finish BFS' })).toBeChecked();
    await assertClean(page, '375 after save');
  });
});
