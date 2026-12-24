import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fixtureJoinResponse } from '../tests/helpers/fixtures';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 375, height: 812 };
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function settleAnimations(page: Page) {
  await page.waitForTimeout(900);
}

async function loginToExplore(page: Page) {
  await page.setViewportSize(DESKTOP);
  await page.goto('/');
  await page.getByRole('button', { name: /^Login$/i }).click();
  await expect(page.getByText('Welcome back')).toBeVisible();
  await page.getByPlaceholder('you@example.com').fill('alex@example.com');
  await page.getByPlaceholder('Minimum 8 characters').fill('password123');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page.getByText('Explore the Network')).toBeVisible();
}

async function waitForFiniteAnimations(page: Page) {
  await page.evaluate(async () => {
    const running = document
      .getAnimations()
      .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity);
    await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
  });
}

async function assertNoAxeViolations(page: Page, exclude: string[] = []) {
  await waitForFiniteAnimations(page);
  let builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  for (const selector of exclude) {
    builder = builder.exclude(selector);
  }
  const results = await builder.analyze();
  expect(
    results.violations,
    results.violations
      .map((v) => `${v.id} (${v.impact}): ${v.help} -> ${v.nodes.map((n) => n.html).join(' | ')}`)
      .join('\n'),
  ).toEqual([]);
}

async function assertNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    scrollWidth,
    `Horizontal overflow detected: scrollWidth=${scrollWidth} > innerWidth=${innerWidth}`,
  ).toBeLessThanOrEqual(innerWidth);
}

async function assertVisibleFocus(page: Page) {
  // 1. Fail if any visible clickable <div> or <span> exists (cannot be reached by Tab / non-semantic).
  const clickableNonInteractive = await page.evaluate(() => {
    const found: string[] = [];
    const nodes = document.querySelectorAll('div, span');
    for (const el of nodes) {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        rect.width === 0 ||
        rect.height === 0
      ) {
        continue;
      }
      const propsKey = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
      if (!propsKey) continue;
      const props = (el as unknown as Record<string, Record<string, unknown>>)[propsKey];
      if (props && typeof props.onClick === 'function') {
        found.push(el.outerHTML.slice(0, 120));
      }
    }
    return found;
  });
  expect(
    clickableNonInteractive,
    `Clickable non-interactive div/span found:\n${clickableNonInteractive.join('\n')}`,
  ).toEqual([]);

  // 2. Tab through every focusable element and verify a visible focus indicator.
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });

  const missingFocus: string[] = [];
  let visitedCount = 0;
  let firstSignature: string | null = null;

  for (let i = 0; i < 150; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) {
        return null;
      }
      const style = window.getComputedStyle(el);
      const hasOutline = style.outlineStyle !== 'none';
      const hasBoxShadow = style.boxShadow !== 'none';
      const sig = `${el.tagName}:${el.getAttribute('aria-label') || ''}:${(el.textContent || '').trim().slice(0, 40)}:${el.getAttribute('placeholder') || ''}:${el.getAttribute('name') || ''}`;
      return {
        hasFocusIndicator: hasOutline || hasBoxShadow,
        outlineStyle: style.outlineStyle,
        boxShadow: style.boxShadow,
        html: el.outerHTML.slice(0, 140),
        sig,
      };
    });

    if (!info) {
      if (visitedCount > 0) break;
      continue;
    }

    if (firstSignature === null) {
      firstSignature = info.sig;
    } else if (info.sig === firstSignature && visitedCount > 1) {
      break;
    }

    visitedCount++;
    if (!info.hasFocusIndicator) {
      missingFocus.push(`${info.html} (outline=${info.outlineStyle}, boxShadow=${info.boxShadow})`);
    }
  }

  expect(visitedCount).toBeGreaterThan(0);
  expect(
    missingFocus,
    `Elements missing visible focus indicator:\n${missingFocus.join('\n')}`,
  ).toEqual([]);
}

test.describe('Frontend accessibility and responsive audit (Spec 003)', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('Landing: axe (desktop & mobile), visible focus, 375px overflow', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    await expect(page.getByText(/THE NEXUS OF/i)).toBeVisible();
    await settleAnimations(page);

    await assertNoAxeViolations(page);
    await assertVisibleFocus(page);

    await page.setViewportSize(MOBILE);
    await settleAnimations(page);
    await assertNoHorizontalOverflow(page);
    await assertNoAxeViolations(page);
  });

  test('Landing: reduced motion stops running CSS animations', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    await expect(page.getByText(/THE NEXUS OF/i)).toBeVisible();
    await page.waitForTimeout(500);

    const runningAnimations = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((anim) => anim.playState === 'running')
        .map((anim) => {
          const target = (anim.effect as KeyframeEffect | null)?.target;
          const desc = target instanceof Element ? `${target.tagName}.${target.className}` : 'unknown';
          return `${anim.constructor.name}@${desc}`;
        }),
    );

    expect(
      runningAnimations,
      `Running animations found under prefers-reduced-motion: reduce:\n${runningAnimations.join('\n')}`,
    ).toEqual([]);
  });

  test('Login: axe (desktop & mobile), visible focus, 375px overflow', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    await page.getByRole('button', { name: /^Login$/i }).click();
    await expect(page.getByText('Welcome back')).toBeVisible();
    await settleAnimations(page);

    await assertNoAxeViolations(page);
    await assertVisibleFocus(page);

    await page.setViewportSize(MOBILE);
    await settleAnimations(page);
    await assertNoHorizontalOverflow(page);
    await assertNoAxeViolations(page);
  });

  test('Explore (with Sidebar & Topbar): axe (desktop & mobile), visible focus, 375px overflow', async ({
    page,
  }) => {
    await loginToExplore(page);
    await expect(page.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeVisible();
    await settleAnimations(page);

    await assertNoAxeViolations(page);
    await assertVisibleFocus(page);

    await page.setViewportSize(MOBILE);
    await settleAnimations(page);
    await assertNoHorizontalOverflow(page);
    await assertNoAxeViolations(page);
  });

  test('Dashboard: axe (desktop & mobile), visible focus, 375px overflow', async ({ page }) => {
    await loginToExplore(page);
    await page.locator('button', { hasText: 'Dashboard' }).first().click();
    await expect(page.getByText('Weekly Wrap')).toBeVisible();
    await settleAnimations(page);

    await assertNoAxeViolations(page);
    await assertVisibleFocus(page);

    await page.setViewportSize(MOBILE);
    await settleAnimations(page);
    await assertNoHorizontalOverflow(page);
    await assertNoAxeViolations(page);
  });

  test('Profile: axe (desktop & mobile), visible focus, 375px overflow', async ({ page }) => {
    await loginToExplore(page);
    await page.locator('button', { hasText: 'Profile' }).first().click();
    await expect(page.getByText('Edit Neural Profile')).toBeVisible();
    await settleAnimations(page);

    await assertNoAxeViolations(page);
    await assertVisibleFocus(page);

    await page.setViewportSize(MOBILE);
    await settleAnimations(page);
    await assertNoHorizontalOverflow(page);
    await assertNoAxeViolations(page);
  });

  test('StudyRoom lobby: axe (desktop & mobile), visible focus, 375px overflow', async ({
    page,
  }) => {
    await loginToExplore(page);
    await page.locator('button', { hasText: 'Study Room' }).first().click();
    await expect(page.getByText('Create a new room')).toBeVisible();
    await settleAnimations(page);

    await assertNoAxeViolations(page);
    await assertVisibleFocus(page);

    await page.setViewportSize(MOBILE);
    await settleAnimations(page);
    await assertNoHorizontalOverflow(page);
    await assertNoAxeViolations(page);
  });

  test('StudyRoom in-room, achievement toast, and quiz modal: axe, focus, overflow, dialog', async ({
    page,
  }) => {
    // Override join response to also exercise AchievementToast
    await page.route('http://127.0.0.1:4999/api/rooms/room-1/join', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': 'http://127.0.0.1:3100',
          'access-control-allow-credentials': 'true',
        },
        body: JSON.stringify({
          ...fixtureJoinResponse,
          unlockedAchievement: {
            code: 'FIRST_ROOM',
            name: 'First Room',
            description: 'Joined your first study room.',
            rarity: 'common',
          },
        }),
      }),
    );

    await loginToExplore(page);
    await page.locator('button', { hasText: 'Study Room' }).first().click();
    await expect(page.getByText('Create a new room')).toBeVisible();

    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByText('Live Chat')).toBeVisible();
    await expect(page.getByText('Achievement unlocked')).toBeVisible();
    await settleAnimations(page);

    // Desktop in-room (live <video> excluded per spec Decisions)
    await assertNoAxeViolations(page, ['video']);
    await assertVisibleFocus(page);

    // Mobile in-room (People / Video / Chat nav + no horizontal overflow)
    await page.setViewportSize(MOBILE);
    await settleAnimations(page);
    await assertNoHorizontalOverflow(page);
    await assertNoAxeViolations(page, ['video']);

    // Exercise mobile People / Video / Chat nav tabs
    for (const label of ['People', 'Chat', 'Video']) {
      await page.getByRole('button', { name: new RegExp(`^${label}$`, 'i') }).click();
      await assertNoHorizontalOverflow(page);
    }

    // Quiz modal on Leave
    await page.setViewportSize(DESKTOP);
    await page.getByRole('button', { name: /^Leave$/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');

    // Accessible name check (aria-labelledby or aria-label)
    const accessibleName = await dialog.evaluate((el) => {
      const label = el.getAttribute('aria-label');
      if (label && label.trim()) return label.trim();
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        const target = document.getElementById(labelledBy);
        return target?.textContent?.trim() || '';
      }
      return '';
    });
    expect(accessibleName.length).toBeGreaterThan(0);

    // Focus moves inside dialog when it opens
    const focusInsideDialog = await dialog.evaluate((el) => el.contains(document.activeElement));
    expect(focusInsideDialog).toBe(true);

    await assertNoAxeViolations(page, ['video']);

    await page.setViewportSize(MOBILE);
    await assertNoHorizontalOverflow(page);
    await assertNoAxeViolations(page, ['video']);
  });
});
