import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E_ORIGIN } from './helpers/origin';
import { joinFromLobby } from './helpers/entry';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const CORS_HEADERS = {
  'access-control-allow-origin': E2E_ORIGIN,
  'access-control-allow-credentials': 'true',
};

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

interface PlanItem {
  id: string;
  text: string;
  done: boolean;
}

interface StudyPlan {
  version: number;
  items: PlanItem[];
  currentId: string | null;
}

async function assertNoOverflowAndAccessible(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow, `Horizontal overflow on ${label}`).toBe(false);

  const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(axe.violations, `Axe violations on ${label}`).toEqual([]);
}

test.describe('Spec 073: Private study plan inside room People and focus return', () => {
  test('supports private plan in room People, continuity with Dashboard, keyboard Escape/Cancel focus return, mobile People, unsaved shared goal retention, and Dashboard y200', async ({
    page,
  }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);

    let planGetCount = 0;
    let plan: StudyPlan = { version: 0, items: [], currentId: null };

    await page.route('http://127.0.0.1:4999/api/users/study-plan', async (route) => {
      const method = route.request().method().toUpperCase();
      if (method === 'OPTIONS') {
        return route.fulfill({
          status: 204,
          headers: {
            ...CORS_HEADERS,
            'access-control-allow-methods': 'GET,PUT,OPTIONS',
            'access-control-allow-headers': 'Content-Type,Authorization',
          },
        });
      }
      if (method === 'GET') {
        planGetCount += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: CORS_HEADERS,
          body: JSON.stringify({ ok: true, plan: structuredClone(plan) }),
        });
      }
      if (method === 'PUT') {
        const body = route.request().postDataJSON() as StudyPlan;
        plan = {
          version: body.version + 1,
          items: structuredClone(body.items),
          currentId: body.currentId,
        };
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: CORS_HEADERS,
          body: JSON.stringify({ ok: true, plan: structuredClone(plan) }),
        });
      }
      return route.fallback();
    });

    // 1. Login and check Dashboard keyboard focus return + y200 at 375px
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await page.getByLabel('Email').fill('alex@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign In|Log In/i }).click();

    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Weekly Wrap' })).toBeVisible();
    expect(planGetCount).toBe(0);

    const dashTrigger = page.getByRole('button', { name: /My study plan/i });
    await dashTrigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: /My study plan/i });
    await expect(dialog).toBeVisible();
    expect(planGetCount).toBe(1);

    const focusInsideDash = await dialog.evaluate((el) => el.contains(document.activeElement));
    expect(focusInsideDash).toBe(true);

    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(dashTrigger).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /^Cancel$/i }).click();
    await expect(dialog).not.toBeVisible();
    await expect(dashTrigger).toBeFocused();

    // Check Dashboard H3 at 375px (first section top <= 200)
    await page.setViewportSize({ width: 375, height: 812 });
    const firstSectionTop = await page.evaluate(() => {
      const main = document.querySelector('[role="main"]');
      const section = main?.querySelector('section');
      return section ? section.getBoundingClientRect().top : 9999;
    });
    expect(firstSectionTop).toBeLessThanOrEqual(200);
    await assertNoOverflowAndAccessible(page, 'dashboard@375');

    // 2. Enter study room as a member at 1440x900
    const getsBeforeRoomEntry = planGetCount;
    expect(getsBeforeRoomEntry).toBe(2);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: /Study Room/i }).first().click();
    await expect(page.getByText('Open study rooms')).toBeVisible();
    await joinFromLobby(page);
    await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();

    const peoplePanel = page.locator('#room-people-panel');
    await expect(peoplePanel).toBeVisible();
    const roomPlanTriggers = peoplePanel.getByRole('button', { name: /My study plan/i });
    await expect(roomPlanTriggers).toHaveCount(1);
    await expect(peoplePanel.getByText(/^Private$/i)).toBeVisible();
    // No automatic fetch on room entry
    expect(planGetCount).toBe(getsBeforeRoomEntry);

    // Start editing shared goals and keep an unsaved draft
    await page.getByRole('button', { name: 'Set goals' }).click();
    const goal1 = peoplePanel.getByLabel(/Goal 1/i);
    await goal1.fill('Unsaved room goal draft');

    // Open My study plan via keyboard from People
    const roomTrigger = roomPlanTriggers.first();
    await roomTrigger.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    const focusInsideRoom = await dialog.evaluate((el) => el.contains(document.activeElement));
    expect(focusInsideRoom).toBe(true);

    // Add task, select current, save, then complete and save
    await dialog.getByLabel(/New task/i).fill('Private flashcards chapter 4');
    await dialog.getByRole('button', { name: /Add task/i }).click();
    const list = dialog.getByRole('list', { name: /Study plan tasks/i });
    await list
      .getByRole('listitem')
      .first()
      .getByRole('button', { name: /Set .* as current task/i })
      .click();
    await dialog.getByRole('button', { name: /Save plan/i }).click();
    await expect(dialog.getByText(/Plan saved/i)).toBeVisible();

    await list.getByRole('listitem').first().getByRole('checkbox').click();
    await dialog.getByRole('button', { name: /Save plan/i }).click();
    await expect(dialog.getByText(/Plan saved/i)).toBeVisible();

    // Close with Escape -> focus returns to roomTrigger
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(roomTrigger).toBeFocused();

    // Reopen and close with Cancel -> focus returns to roomTrigger
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /^Cancel$/i }).click();
    await expect(dialog).not.toBeVisible();
    await expect(roomTrigger).toBeFocused();

    // Unsaved shared goal draft is preserved
    await expect(goal1).toHaveValue('Unsaved room goal draft');

    // People collapse still works
    await page.getByRole('button', { name: /Hide people/i }).click();
    await expect(page.getByRole('button', { name: /Show people/i })).toBeVisible();
    await page.getByRole('button', { name: /Show people/i }).click();
    await expect(peoplePanel).toBeVisible();

    // Responsive checks at 1440, 1024, and 375
    await assertNoOverflowAndAccessible(page, 'room-people@1440');

    await page.setViewportSize({ width: 1024, height: 900 });
    await expect(roomTrigger).toBeVisible();
    await assertNoOverflowAndAccessible(page, 'room-people@1024');

    await page.setViewportSize({ width: 375, height: 812 });
    await page
      .locator('nav[aria-label="Study room views"]')
      .getByRole('button', { name: /^People$/i })
      .click();
    await expect(roomTrigger).toBeVisible();
    await expect(peoplePanel.getByText(/^Private$/i)).toBeVisible();
    const box = await roomTrigger.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    await assertNoOverflowAndAccessible(page, 'room-people@375');

    // Open and close via Escape on mobile People
    await roomTrigger.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await assertNoOverflowAndAccessible(page, 'room-plan-sheet@375');
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(roomTrigger).toBeFocused();

    // 3. Navigate back to Dashboard and confirm the exact same saved owner plan appears
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/dashboard');
    await page.getByRole('button', { name: /My study plan/i }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Private flashcards chapter 4')).toBeVisible();
    await expect(dialog.getByRole('listitem').first().getByRole('checkbox')).toBeChecked();
  });
});
