import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E_ORIGIN } from './helpers/origin';
import { waitForFiniteAnimations } from './helpers/animations';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import {
  fixtureLastSession,
  fixtureLobby,
  fixtureOnboardingPending,
  fixtureOnboardingWithTopics,
  fixturePublicRoom,
  fixtureUser,
} from '../tests/helpers/fixtures';

const CORS_HEADERS = {
  'access-control-allow-origin': E2E_ORIGIN,
  'access-control-allow-credentials': 'true',
};

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function waitForPageReady(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await waitForFiniteAnimations(page);
}

async function authenticate(page: Page) {
  await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify({ ok: true, accessToken: 'e2e-token-079', user: fixtureUser }),
    }),
  );
  await page.route('http://127.0.0.1:4999/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify({ ok: true, user: fixtureUser }),
    }),
  );
}

async function assertNoOverflowTargetsAndAxe(page: Page, label: string, checkTargets = false) {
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
          bad.push(
            `${el.tagName} "${(el.textContent || el.getAttribute('aria-label') || '').trim()}" (${r.width.toFixed(1)}x${r.height.toFixed(1)})`,
          );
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

test.describe('Spec 079: Mobile Explore discovery above bottom navigation', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
    await authenticate(page);
  });

  test('live scenario at 375x812 scroll zero shows first room title fully above fixed bottom nav with Rejoin and onboarding present', async ({
    page,
  }) => {
    await page.route('http://127.0.0.1:4999/api/users/last-session', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          room: {
            ...fixtureLastSession.room!,
            title: 'Distributed Systems Reading Room',
            topic: 'Algorithms',
            hostName: 'Dan Patel',
            participantCount: 0,
            state: 'open',
            join: { allowed: true },
          },
        }),
      }),
    );

    await page.route('http://127.0.0.1:4999/api/users/onboarding', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify(fixtureOnboardingPending),
      }),
    );

    await page.route(/http:\/\/127\.0\.0\.1:4999\/api\/rooms(\?|$)/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ...fixtureLobby,
          publicRooms: [
            {
              ...fixturePublicRoom,
              id: 'room-lofi',
              slug: 'lo-fi-calculus-cafe',
              title: 'Lo-Fi Calculus Café',
              topic: 'Mathematics',
              difficultyLevel: 'advanced',
              roomType: 'chill',
              hostName: 'Cara Lim',
              participantCount: 2,
              maxCapacity: 2,
              state: 'open',
            },
            {
              ...fixturePublicRoom,
              id: 'room-algo',
              slug: 'algorithms-quiet-focus-desk',
              title: 'Algorithms Quiet Focus Desk',
              topic: 'Algorithms',
              difficultyLevel: 'intermediate',
              roomType: 'focus',
              hostName: 'Bob Rivera',
              participantCount: 1,
              maxCapacity: 6,
              state: 'open',
            },
          ],
        }),
      }),
    );

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/explore');
    await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();
    await waitForPageReady(page);

    // Ensure scroll zero
    const scrollY = await page.evaluate(() => window.scrollY);
    expect(scrollY).toBe(0);

    // Rejoin and onboarding remain visible in original order with all actions
    const rejoin = page.getByRole('region', { name: 'Rejoin' });
    const onboarding = page.getByRole('region', { name: 'Study preferences' });
    const studyRoomsHeading = page.getByRole('heading', { name: 'Study rooms' });
    await expect(rejoin).toBeVisible();
    await expect(onboarding).toBeVisible();
    await expect(rejoin).toContainText('Distributed Systems Reading Room');
    await expect(rejoin).toContainText('Algorithms');
    await expect(rejoin).toContainText('Dan Patel');
    await expect(rejoin).toContainText('0 people online');
    await expect(rejoin.getByRole('button', { name: 'Rejoin' })).toBeVisible();
    await expect(onboarding.getByRole('button', { name: 'Choose topics' })).toBeVisible();
    await expect(onboarding.getByRole('button', { name: 'Skip' })).toBeVisible();

    const rejoinBox = (await rejoin.boundingBox())!;
    const onboardingBox = (await onboarding.boundingBox())!;
    const headingBox = (await studyRoomsHeading.boundingBox())!;
    expect(rejoinBox.y).toBeLessThan(onboardingBox.y);
    expect(onboardingBox.y).toBeLessThan(headingBox.y);

    // Search and Quick study directly accessible; secondary filters collapsed
    await expect(page.getByRole('button', { name: /Quick study/i })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Search rooms' })).toBeVisible();
    const filtersToggle = page.getByRole('button', { name: /^Filters/i });
    await expect(filtersToggle).toBeVisible();
    await expect(filtersToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('combobox', { name: 'Topic' })).toBeHidden();

    // First room title fully above fixed bottom navigation at scroll zero
    const firstTitle = page.getByRole('heading', { name: 'Lo-Fi Calculus Café' });
    await expect(firstTitle).toBeVisible();
    const titleBox = (await firstTitle.boundingBox())!;
    const navBox = (await page.getByRole('navigation', { name: 'Mobile navigation' }).boundingBox())!;
    expect(titleBox.y).toBeGreaterThanOrEqual(0);
    expect(titleBox.y + titleBox.height).toBeLessThanOrEqual(navBox.y);

    await assertNoOverflowTargetsAndAxe(page, 'live-scenario@375', true);
  });

  test('mobile disclosure preserves URL, unknown topics, sort eligibility, back navigation and running timer across edits and resize', async ({
    page,
  }) => {
    await page.route('http://127.0.0.1:4999/api/users/onboarding', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify(fixtureOnboardingWithTopics),
      }),
    );

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/explore?topic=custom-quantum&level=advanced&sort=popular');
    await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();

    const filtersToggle = page.getByRole('button', { name: /^Filters/i });
    await expect(filtersToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(filtersToggle).toContainText('2');

    // Start Quick study timer and collapse dialog
    const quickStudy = page.getByRole('button', { name: /Quick study/i });
    await quickStudy.click();
    const dialog = page.getByRole('dialog', { name: /Quick study/i });
    await dialog.getByRole('button', { name: /^Start$/i }).click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(quickStudy).toContainText(/25:00|24:5\d/);

    // Keyboard open disclosure
    await filtersToggle.focus();
    await page.keyboard.press('Enter');
    await expect(filtersToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('combobox', { name: 'Topic' })).toContainText('custom-quantum');
    await expect(page.getByRole('combobox', { name: 'Sort' })).toContainText('Most people');

    // Edit state filter -> count becomes 3, URL updates, timer stays running
    await page.getByRole('combobox', { name: 'State' }).click();
    await page.getByRole('option', { name: 'Focusing' }).click();
    await expect(page).toHaveURL(/state=focusing/);
    await expect(filtersToggle).toContainText('3');
    await expect(quickStudy).toContainText(/25:00|24:5\d/);

    // Resize to desktop 1440 -> controls inline, disclosure hidden, timer & unknown topic & sort preserved
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(filtersToggle).toBeHidden();
    await expect(page.getByRole('combobox', { name: 'Topic' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Topic' })).toContainText('custom-quantum');
    await expect(page.getByRole('combobox', { name: 'Sort' })).toContainText('Most people');
    await expect(quickStudy).toContainText(/25:00|24:5\d/);

    // Resize back to 375 -> Clear filters clears filters while preserving sort=popular and timer
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page).toHaveURL(/\/explore\?sort=popular$/);
    await expect(quickStudy).toContainText(/25:00|24:5\d/);

    // Back navigation restores prior filter URL
    await page.goBack();
    await expect(page).toHaveURL(/topic=custom-quantum/);
    await expect(page).toHaveURL(/state=focusing/);
  });

  test('handles long names, empty results and keeps desktop controls inline at 1440, 1024 and 375', async ({
    page,
  }) => {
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
              'Comparative Constitutional Law and Distributed Consensus Seminar With Extended Reading List',
            topic: 'Distributed Systems & Formal Verification',
            hostName: 'Alexandria Konstantopoulos-Montgomery',
            participantCount: 0,
            state: 'open',
            join: { allowed: true },
          },
        }),
      }),
    );

    await page.route('http://127.0.0.1:4999/api/users/onboarding', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify(fixtureOnboardingPending),
      }),
    );

    await page.route(/http:\/\/127\.0\.0\.1:4999\/api\/rooms(\?|$)/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ...fixtureLobby,
          publicRooms: [],
          hasMore: false,
        }),
      }),
    );

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/explore?level=advanced');
    await expect(page.getByText('No rooms match these filters.')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Topic' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Level' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'State' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Filters/i })).toBeHidden();
    await assertNoOverflowTargetsAndAxe(page, 'long-empty@1440');

    await page.setViewportSize({ width: 1024, height: 900 });
    await expect(page.getByRole('combobox', { name: 'Topic' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Filters/i })).toBeHidden();
    await assertNoOverflowTargetsAndAxe(page, 'long-empty@1024');

    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByRole('button', { name: /^Filters/i })).toBeVisible();
    await expect(page.getByText('No rooms match these filters.')).toBeVisible();
    await assertNoOverflowTargetsAndAxe(page, 'long-empty@375', true);
  });
});
