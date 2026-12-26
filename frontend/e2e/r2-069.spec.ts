import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E_ORIGIN } from './helpers/origin';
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

async function assertClean(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow, `Horizontal overflow on ${label}`).toBe(false);

  const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(axe.violations, `Axe violations on ${label}`).toEqual([]);
}

test.describe('Spec 069: Private study plan on Dashboard', () => {
  test('supports building, reordering, selecting current, saving, reloading, cancelling, 409 conflict recovery, account switch, keyboard, and responsive viewports', async ({
    page,
  }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);

    let activeAccount: 'a' | 'b' = 'a';
    let forceConflictOnce = false;
    let planGetCount = 0;

    const plans: Record<'a' | 'b', StudyPlan> = {
      a: { version: 0, items: [], currentId: null },
      b: {
        version: 2,
        items: [
          {
            id: '99999999-9999-4999-8999-999999999999',
            text: 'Second learner private goal',
            done: false,
          },
        ],
        currentId: null,
      },
    };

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
          body: JSON.stringify({ ok: true, plan: structuredClone(plans[activeAccount]) }),
        });
      }

      if (method === 'PUT') {
        if (forceConflictOnce) {
          forceConflictOnce = false;
          plans[activeAccount] = {
            version: plans[activeAccount].version + 1,
            items: [
              {
                id: '88888888-8888-4888-8888-888888888888',
                text: 'Updated from another device',
                done: false,
              },
            ],
            currentId: null,
          };
          return route.fulfill({
            status: 409,
            contentType: 'application/json',
            headers: CORS_HEADERS,
            body: JSON.stringify({
              ok: false,
              code: 'INVALID_STATE',
              message: 'Your study plan was updated elsewhere. Reload to load the latest version.',
            }),
          });
        }

        const body = route.request().postDataJSON() as StudyPlan;
        plans[activeAccount] = {
          version: body.version + 1,
          items: structuredClone(body.items),
          currentId: body.currentId,
        };
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: CORS_HEADERS,
          body: JSON.stringify({ ok: true, plan: structuredClone(plans[activeAccount]) }),
        });
      }

      return route.fallback();
    });

    // Log in via UI
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await page.getByLabel('Email').fill('alex@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign In|Log In/i }).click();

    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Weekly Wrap' })).toBeVisible();
    expect(planGetCount).toBe(0);

    // Open My study plan via keyboard
    const trigger = page.getByRole('button', { name: /My study plan/i });
    await trigger.focus();
    await page.keyboard.press('Enter');

    const dialog = page.getByRole('dialog', { name: /My study plan/i });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/No tasks in your study plan yet/i)).toBeVisible();
    expect(planGetCount).toBe(1);

    // Build a plan
    const newInput = dialog.getByLabel(/New task/i);
    await newInput.fill('Read chapter 4 on graphs');
    await dialog.getByRole('button', { name: /Add task/i }).click();
    await newInput.fill('Solve 3 BFS problems');
    await dialog.getByRole('button', { name: /Add task/i }).click();

    // Reorder: move second task up
    const list = dialog.getByRole('list', { name: /Study plan tasks/i });
    await list.getByRole('listitem').nth(1).getByRole('button', { name: /Move .* up/i }).click();
    await expect(list.getByRole('listitem').nth(0)).toContainText('Solve 3 BFS problems');

    // Choose current task
    await list
      .getByRole('listitem')
      .nth(0)
      .getByRole('button', { name: /Set .* as current task/i })
      .click();
    await expect(
      list.getByRole('listitem').nth(0).getByRole('button', { name: /Clear .* as current task/i }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Save
    await dialog.getByRole('button', { name: /Save plan/i }).click();
    await expect(dialog.getByText(/Plan saved/i)).toBeVisible();

    // Check 1440, 1024, and 375 viewports with axe + overflow
    await assertClean(page, 'plan-open@1440');
    await page.setViewportSize({ width: 1024, height: 900 });
    await assertClean(page, 'plan-open@1024');
    await page.setViewportSize({ width: 375, height: 812 });
    await assertClean(page, 'plan-open@375');
    await page.setViewportSize({ width: 1440, height: 900 });

    // Reload page and reopen -> saved state persists
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Weekly Wrap' })).toBeVisible();
    await page.getByRole('button', { name: /My study plan/i }).click();
    await expect(dialog).toBeVisible();
    await expect(list.getByRole('listitem').nth(0)).toContainText('Solve 3 BFS problems');
    await expect(
      list.getByRole('listitem').nth(0).getByRole('button', { name: /Clear .* as current task/i }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Complete current task -> clears currentId
    await list.getByRole('listitem').nth(0).getByRole('checkbox').click();
    await dialog.getByRole('button', { name: /Save plan/i }).click();
    await expect(dialog.getByText(/Plan saved/i)).toBeVisible();
    expect(plans.a.currentId).toBeNull();

    // Cancel edits
    await dialog.getByLabel(/New task/i).fill('Discarded draft task');
    await dialog.getByRole('button', { name: /Add task/i }).click();
    await expect(dialog.getByText('Discarded draft task')).toBeVisible();
    await dialog.getByRole('button', { name: /^Cancel$/i }).click();
    await expect(dialog).not.toBeVisible();

    // Reopen and simulate 409 conflict
    await page.getByRole('button', { name: /My study plan/i }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Discarded draft task')).not.toBeVisible();

    await dialog.getByLabel(/New task/i).fill('Local conflict draft');
    await dialog.getByRole('button', { name: /Add task/i }).click();
    forceConflictOnce = true;
    await dialog.getByRole('button', { name: /Save plan/i }).click();

    await expect(dialog.getByRole('alert')).toContainText(/discard/i);
    await expect(dialog.getByText('Local conflict draft')).toBeVisible();
    await dialog.getByRole('button', { name: /Reload latest plan/i }).click();
    await expect(dialog.getByText('Updated from another device')).toBeVisible();
    await expect(dialog.getByText('Local conflict draft')).not.toBeVisible();

    // Close with Escape
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();

    // Simulate account switch to account B
    activeAccount = 'b';
    let accountBLoggedIn = false;
    const userB = {
      id: 'user-2',
      email: 'sam@example.com',
      username: 'samchen',
      displayName: 'Sam Chen',
      avatarUrl: null,
      headline: 'Systems learner',
      level: 'intermediate',
      role: 'user',
    };
    await page.route('http://127.0.0.1:4999/api/auth/login', (route) => {
      accountBLoggedIn = true;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          accessToken: 'e2e-token-user-b',
          user: userB,
        }),
      });
    });
    await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) => {
      if (!accountBLoggedIn) {
        return route.fulfill({
          status: 401,
          contentType: 'application/json',
          headers: CORS_HEADERS,
          body: JSON.stringify({
            ok: false,
            code: 'UNAUTHENTICATED',
            message: 'Refresh token is required.',
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          accessToken: 'e2e-token-user-b',
          user: userB,
        }),
      });
    });
    await page.route('http://127.0.0.1:4999/api/auth/me', (route) => {
      if (!accountBLoggedIn) {
        return route.fulfill({
          status: 401,
          contentType: 'application/json',
          headers: CORS_HEADERS,
          body: JSON.stringify({
            ok: false,
            code: 'UNAUTHENTICATED',
            message: 'Access token is required.',
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, user: userB }),
      });
    });

    await page.getByRole('button', { name: /Log out|Sign out/i }).first().click();
    await page.goto('/login');
    await page.getByLabel('Email').fill('sam@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign In|Log In/i }).click();
    await expect(page).toHaveURL(/\/explore/);

    await page.goto('/dashboard');
    await page.getByRole('button', { name: /My study plan/i }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Second learner private goal')).toBeVisible();
    await expect(dialog.getByText('Updated from another device')).not.toBeVisible();
  });
});
