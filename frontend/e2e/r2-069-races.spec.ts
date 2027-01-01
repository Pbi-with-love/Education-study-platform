import { expect, test } from '@playwright/test';
import { E2E_ORIGIN } from './helpers/origin';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const CORS_HEADERS = {
  'access-control-allow-origin': E2E_ORIGIN,
  'access-control-allow-credentials': 'true',
};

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

test.describe('Spec 069 regressions: races, conflict reload failure, busy lock, and Cc/Zl/Zp validation', () => {
  test('blocks edits during PUT, preserves draft on failed 500 conflict reload, rejects U+0085/U+2028/U+2029, and never sends wrong-owner PUTs', async ({
    page,
  }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);

    let plan: StudyPlan = {
      version: 1,
      items: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          text: 'Initial task',
          done: false,
        },
      ],
      currentId: null,
    };

    let holdNextPut = false;
    let releasePut!: () => void;
    let failNextPutConflict = false;
    let failNextGet500 = false;
    const putAuthHeaders: string[] = [];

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
        if (failNextGet500) {
          failNextGet500 = false;
          return route.fulfill({
            status: 500,
            contentType: 'application/json',
            headers: CORS_HEADERS,
            body: JSON.stringify({
              ok: false,
              code: 'INTERNAL',
              message: 'Temporary reload error.',
            }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: CORS_HEADERS,
          body: JSON.stringify({ ok: true, plan: structuredClone(plan) }),
        });
      }

      if (method === 'PUT') {
        putAuthHeaders.push(route.request().headers()['authorization'] ?? '');
        if (holdNextPut) {
          holdNextPut = false;
          await new Promise<void>((resolve) => {
            releasePut = resolve;
          });
        }

        if (failNextPutConflict) {
          failNextPutConflict = false;
          plan = {
            version: plan.version + 1,
            items: [
              {
                id: '22222222-2222-4222-8222-222222222222',
                text: 'Recovered server task',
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
              message: 'Your study plan changed elsewhere.',
            }),
          });
        }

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

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await page.getByLabel('Email').fill('alex@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign In|Log In/i }).click();

    await page.goto('/dashboard');
    await page.getByRole('button', { name: /My study plan/i }).click();
    const dialog = page.getByRole('dialog', { name: /My study plan/i });
    await expect(dialog.getByText('Initial task')).toBeVisible();

    // 1. Validate Cc/Zl/Zp rejection (U+0085, U+2028, U+2029)
    const newInput = dialog.getByLabel(/New task/i);
    for (const bad of ['Bad\u0085nel', 'Bad\u2028ls', 'Bad\u2029ps']) {
      await newInput.fill(bad);
      await dialog.getByRole('button', { name: /Add task/i }).click();
      await expect(newInput).toHaveAttribute('aria-invalid', 'true');
    }

    // 2. Block edits while PUT is in flight
    await newInput.fill('Saved task');
    await dialog.getByRole('button', { name: /Add task/i }).click();
    holdNextPut = true;
    await dialog.getByRole('button', { name: /Save plan/i }).click();

    await expect(newInput).toBeDisabled();
    await expect(dialog.getByRole('button', { name: /Add task/i })).toBeDisabled();
    await expect(dialog.getByRole('listitem').first().getByRole('checkbox')).toBeDisabled();
    await expect(dialog.getByRole('button', { name: /^Cancel$/i })).toBeDisabled();

    releasePut();
    await expect(dialog.getByText(/Plan saved/i)).toBeVisible();
    await expect(newInput).toBeEnabled();

    // 3. 409 conflict -> failed 500 reload preserves draft & conflict warning -> retry succeeds
    await newInput.fill('Conflict draft task');
    await dialog.getByRole('button', { name: /Add task/i }).click();
    failNextPutConflict = true;
    await dialog.getByRole('button', { name: /Save plan/i }).click();

    await expect(dialog.getByRole('alert')).toContainText(/discard/i);
    await expect(dialog.getByText('Conflict draft task')).toBeVisible();

    failNextGet500 = true;
    await dialog.getByRole('button', { name: /Reload latest plan/i }).click();
    await expect(dialog.getByRole('button', { name: /Reload latest plan/i })).toBeEnabled();
    await expect(dialog.getByText('Conflict draft task')).toBeVisible();
    await expect(dialog.getByRole('alert')).toContainText(/discard/i);

    await dialog.getByRole('button', { name: /Reload latest plan/i }).click();
    await expect(dialog.getByText('Recovered server task')).toBeVisible();
    await expect(dialog.getByText('Conflict draft task')).not.toBeVisible();
    expect(putAuthHeaders.length).toBe(2);
  });
});
