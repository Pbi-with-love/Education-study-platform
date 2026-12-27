import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E_ORIGIN } from './helpers/origin';
import { waitForFiniteAnimations } from './helpers/animations';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import {
  fixtureHistoryRoom,
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureOtherUser,
  fixtureUser,
} from '../tests/helpers/fixtures';

const CORS_HEADERS = {
  'access-control-allow-origin': E2E_ORIGIN,
  'access-control-allow-credentials': 'true',
};

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

interface StudyPlan {
  version: number;
  items: { id: string; text: string; done: boolean }[];
  currentId: string | null;
}

async function waitForPageReady(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await waitForFiniteAnimations(page);
}

async function authenticateAs(page: Page, user: typeof fixtureUser) {
  await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify({ ok: true, accessToken: `e2e-token-${user.id}`, user }),
    }),
  );
  await page.route('http://127.0.0.1:4999/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify({ ok: true, user }),
    }),
  );
}

async function assertLayoutAndAccessibility(page: Page, label: string, checkTargets = false) {
  await waitForPageReady(page);
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    scrollWidth,
    `${label}: horizontal overflow (${scrollWidth} > ${innerWidth})`,
  ).toBeLessThanOrEqual(innerWidth);

  if (checkTargets) {
    const small = await page.evaluate(() => {
      const bad: string[] = [];
      for (const el of Array.from(
        document.querySelectorAll<HTMLElement>('button, a[href], input, textarea, select'),
      )) {
        const s = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (
          s.display === 'none' ||
          s.visibility === 'hidden' ||
          parseFloat(s.opacity) === 0 ||
          r.width === 0 ||
          r.height === 0 ||
          el.classList.contains('sr-only')
        ) {
          continue;
        }
        if (r.width < 43.5 || r.height < 43.5) {
          bad.push(`${el.tagName} "${(el.textContent || el.getAttribute('aria-label') || '').trim()}" (${r.width.toFixed(1)}x${r.height.toFixed(1)})`);
        }
      }
      return bad;
    });
    expect(small, `${label}: touch targets smaller than 44px`).toEqual([]);
  }

  const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(
    axe.violations,
    `${label}: axe violations -> ${axe.violations.map((v) => `${v.id}: ${v.help}`).join('; ')}`,
  ).toEqual([]);
}

async function firstSectionTop(page: Page): Promise<number> {
  return page.evaluate(() => {
    const main = document.querySelector('[role="main"]');
    const section = main?.querySelector('section');
    return section ? section.getBoundingClientRect().top : 9999;
  });
}

test.describe('Spec 076: Explore personal study desk, private plan and RejoinCard', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('no recent room: compact header, private plan keyboard open/save/cancel/Escape, no GET on arrival, y<=200 at 375px', async ({
    page,
  }) => {
    await authenticateAs(page, fixtureUser);

    let planGetCount = 0;
    let plan: StudyPlan = {
      version: 1,
      items: [{ id: 'p-1', text: 'Private organic chemistry notes', done: false }],
      currentId: 'p-1',
    };

    await page.route('http://127.0.0.1:4999/api/users/last-session', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, room: null }),
      }),
    );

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

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/explore');
    await expect(page.getByRole('heading', { name: 'Explore the Network' })).toBeVisible();
    await expect(
      page.getByText('Discover active study nodes and trending knowledge clusters.'),
    ).toHaveCount(0);

    // No recent room -> no empty rejoin section, no GET on arrival, no private task leaked
    await expect(page.getByRole('region', { name: 'Rejoin' })).toHaveCount(0);
    expect(planGetCount).toBe(0);
    await expect(page.getByText('Private organic chemistry notes')).toHaveCount(0);

    const planTrigger = page.getByRole('button', { name: /My study plan/i });
    await expect(planTrigger).toHaveCount(1);

    // Decorative motif inside Explore header
    const hasMotif = await page.evaluate(() => {
      const main = document.querySelector('[role="main"]');
      const header = main?.querySelector('header');
      return Boolean(header?.querySelector('svg[aria-hidden="true"]'));
    });
    expect(hasMotif).toBe(true);

    expect(await firstSectionTop(page)).toBeLessThanOrEqual(208);
    await assertLayoutAndAccessibility(page, 'explore-no-recent@1440');

    // Keyboard open, save, Escape focus return
    await planTrigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: /My study plan/i });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Private organic chemistry notes')).toBeVisible();
    expect(planGetCount).toBe(1);

    await dialog.getByLabel(/New task/i).fill('Draft thesis outline');
    await dialog.getByRole('button', { name: /Add task/i }).click();
    await dialog.getByRole('button', { name: /Save/i }).click();
    await expect(dialog.getByRole('status')).toHaveText('Plan saved.');
    await expect(dialog.getByText('Draft thesis outline')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(planTrigger).toBeFocused();
    await expect(page.getByText('Draft thesis outline')).toHaveCount(0);

    // Reopen, edit and cancel -> focus returns
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/New task/i).fill('Discard me');
    await dialog.getByRole('button', { name: /Add task/i }).click();
    await dialog.getByRole('button', { name: /^Cancel$/i }).click();
    await expect(dialog).toBeHidden();
    await expect(planTrigger).toBeFocused();

    // Check 1024 and 375 viewports (y <= 200 at 375px)
    await page.setViewportSize({ width: 1024, height: 900 });
    await assertLayoutAndAccessibility(page, 'explore-no-recent@1024');

    await page.setViewportSize({ width: 375, height: 812 });
    expect(await firstSectionTop(page)).toBeLessThanOrEqual(200);
    await assertLayoutAndAccessibility(page, 'explore-no-recent@375', true);
  });

  test('eligible room, full room, retry, long names and y<=200 at 375px with RejoinCard', async ({
    page,
  }) => {
    await authenticateAs(page, fixtureUser);

    // 1. Eligible room with retry on first join failure
    let joinCalls = 0;
    await page.route(`http://127.0.0.1:4999/api/rooms/${fixtureHistoryRoom.id}/join`, (route) => {
      joinCalls += 1;
      if (joinCalls === 1) {
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          headers: CORS_HEADERS,
          body: JSON.stringify({ ok: false, code: 'INTERNAL', message: 'Temporary server error.' }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({ ...fixtureJoinResponse, room: fixtureHistoryRoom }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/explore');
    const rejoinSection = page.getByRole('region', { name: 'Rejoin' });
    await expect(rejoinSection).toBeVisible();
    await expect(rejoinSection).toContainText(fixtureHistoryRoom.title);
    await expect(rejoinSection).toContainText(fixtureHistoryRoom.hostName);
    await expect(rejoinSection).toContainText(fixtureHistoryRoom.topic);
    await expect(page.getByRole('button', { name: /My study plan/i })).toHaveCount(1);

    await assertLayoutAndAccessibility(page, 'explore-rejoin@1440');

    await page.setViewportSize({ width: 375, height: 812 });
    expect(await firstSectionTop(page)).toBeLessThanOrEqual(200);
    await assertLayoutAndAccessibility(page, 'explore-rejoin@375', true);

    // First click fails -> alert shown -> retry succeeds
    await page.setViewportSize({ width: 1440, height: 900 });
    await rejoinSection.getByRole('button', { name: /Rejoin/i }).click();
    await expect(rejoinSection.getByRole('alert')).toBeVisible();
    expect(joinCalls).toBe(1);

    await rejoinSection.getByRole('button', { name: /Rejoin/i }).click();
    await expect(page).toHaveURL(new RegExp(`/rooms/${fixtureHistoryRoom.slug}$`));
    expect(joinCalls).toBe(2);

    // 2. Full room + long names at 375, 1024, 1440
    await page.route('http://127.0.0.1:4999/api/users/last-session', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          room: {
            ...fixtureLastSession.room!,
            title:
              'Advanced Comparative Constitutional Law and Distributed Consensus Reading Seminar Group Alpha',
            hostName: 'Nguyen Thi Phuong Thao Extended Host Display Name',
            topic: 'Constitutional Law & Distributed Systems',
            state: 'break',
            participantCount: 10,
            join: { allowed: false, code: 'ROOM_FULL' },
          },
        }),
      }),
    );

    // Reload fresh so user is not currently in the room
    await page.goto('/explore');
    const fullRejoin = page.getByRole('region', { name: 'Rejoin' });
    await expect(fullRejoin).toBeVisible();
    await expect(fullRejoin.getByRole('button', { name: /Rejoin/i })).toBeDisabled();
    await expect(fullRejoin.getByText('This room is full right now.')).toBeVisible();

    for (const width of [1440, 1024, 375]) {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await assertLayoutAndAccessibility(page, `explore-full-long@${width}`, width === 375);
    }
  });

  test('direct account change isolates private study plan content', async ({ page }) => {
    let activeUser = fixtureUser;
    const plansByUser: Record<string, StudyPlan> = {
      [fixtureUser.id]: {
        version: 1,
        items: [{ id: 'u1-1', text: 'Alex private calculus set', done: false }],
        currentId: 'u1-1',
      },
      [fixtureOtherUser.id]: {
        version: 1,
        items: [{ id: 'u2-1', text: 'Maya private biology notes', done: false }],
        currentId: 'u2-1',
      },
    };

    await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          accessToken: `token-${activeUser.id}`,
          user: activeUser,
        }),
      }),
    );
    await page.route('http://127.0.0.1:4999/api/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, user: activeUser }),
      }),
    );
    await page.route('http://127.0.0.1:4999/api/auth/login', (route) => {
      activeUser = fixtureOtherUser;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          accessToken: `token-${activeUser.id}`,
          user: activeUser,
        }),
      });
    });
    await page.route('http://127.0.0.1:4999/api/users/study-plan', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, plan: structuredClone(plansByUser[activeUser.id]) }),
      }),
    );

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/explore');
    await page.getByRole('button', { name: /My study plan/i }).click();
    const dialog = page.getByRole('dialog', { name: /My study plan/i });
    await expect(dialog.getByText('Alex private calculus set')).toBeVisible();
    await page.keyboard.press('Escape');

    // Switch account via logout + login
    await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: false, message: 'Logged out.' }),
      }),
    );
    await page.getByRole('button', { name: /Log out/i }).first().click();
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole('button', { name: 'Login to Continue' }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel('Email').fill('maya@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign In|Log In/i }).click();
    await expect(page).toHaveURL(/\/explore/);

    await expect(page.getByText('Alex private calculus set')).toHaveCount(0);
    await page.getByRole('button', { name: /My study plan/i }).click();
    await expect(dialog.getByText('Maya private biology notes')).toBeVisible();
    await expect(dialog.getByText('Alex private calculus set')).toHaveCount(0);
  });
});
