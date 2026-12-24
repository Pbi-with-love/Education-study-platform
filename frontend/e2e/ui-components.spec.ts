import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fixtureJoinResponse } from '../tests/helpers/fixtures';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const DESKTOP = { width: 1440, height: 900 };
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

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

async function waitForRouteTransition(page: Page, outgoingText?: string) {
  if (outgoingText) {
    await expect(page.getByText(outgoingText)).toHaveCount(0);
  }
  await expect(page.locator('[role="main"] > div:not(.hidden)').first()).toHaveCSS('opacity', '1');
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

async function assertFocusTrap(page: Page) {
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      return Boolean(dialog && dialog.contains(document.activeElement));
    });
    expect(inside, `Tab #${i + 1} escaped dialog`).toBe(true);
  }
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Shift+Tab');
    const inside = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      return Boolean(dialog && dialog.contains(document.activeElement));
    });
    expect(inside, `Shift+Tab #${i + 1} escaped dialog`).toBe(true);
  }
}

test.describe('shadcn/ui interactive & accessibility checks (Spec 021)', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('EditProfileModal: focus trap, scroll lock/unlock, 375x500 fit & scroll, axe clean, reduced motion', async ({
    page,
  }) => {
    await loginToExplore(page);
    await page.locator('button', { hasText: 'Profile' }).first().click();
    await expect(page.getByRole('button', { name: /Edit Neural Profile/i })).toBeVisible();

    // Open dialog
    await page.getByRole('button', { name: /Edit Neural Profile/i }).click();
    await expect(page.getByRole('dialog', { name: /Edit Neural Profile/i })).toBeVisible();

    // Focus trap (Tab and Shift+Tab stay inside)
    await assertFocusTrap(page);

    // Axe clean with profile dialog open
    await waitForRouteTransition(page, 'Explore the Network');
    await assertNoAxeViolations(page);

    // Page behind does not scroll while dialog is open
    await page.setViewportSize({ width: 1440, height: 600 });
    const openPageHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(openPageHeight).toBeGreaterThan(600);
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(100);
    const scrollDuring = await page.evaluate(() => window.scrollY);
    expect(scrollDuring).toBe(scrollBefore);

    // Fits and scrolls at 375x500 with no horizontal overflow
    await page.setViewportSize({ width: 375, height: 500 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

    const canScrollDialog = await page.evaluate(() => {
      const overlay = document.querySelector('[data-slot="dialog-overlay"]') as HTMLElement | null;
      const content = document.querySelector('[role="dialog"]') as HTMLElement | null;
      const check = (el: HTMLElement | null) => {
        if (!el) return false;
        const style = window.getComputedStyle(el);
        const overflowY = style.overflowY;
        return (
          (overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight
        );
      };
      return check(overlay) || check(content);
    });
    expect(canScrollDialog).toBe(true);

    // Escape closes and restores page scrolling
    await page.setViewportSize({ width: 1440, height: 600 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Page can scroll again after dialog closes
    const closedPageHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(closedPageHeight).toBeGreaterThan(600);
    await page.evaluate(() => window.scrollTo(0, 200));
    const scrollAfter = await page.evaluate(() => window.scrollY);
    expect(scrollAfter).toBeGreaterThan(0);
    await page.setViewportSize(DESKTOP);

    // Reduced motion: opening dialog has no running animations
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: /Edit Neural Profile/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const runningAnimations = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === 'running')
        .map((a) => {
          const target = (a.effect as KeyframeEffect | null)?.target;
          return target instanceof Element ? `${target.tagName}.${target.className}` : 'unknown';
        }),
    );
    expect(runningAnimations).toEqual([]);
  });

  test('StudyRoom: Quiz focus trap, 375x500 fit, Back hides quiz; Pomodoro menu >=44px, focus outline, axe; Toast focus outline & axe', async ({
    page,
  }) => {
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

    // Toast: axe clean + focusable with visible outline
    await waitForRouteTransition(page, 'Explore the Network');
    await assertNoAxeViolations(page, ['video']);
    const toastItem = page.locator('[data-sonner-toast]').first();
    await expect(toastItem).toBeVisible();
    await page.keyboard.press('Tab');
    await toastItem.focus();
    const toastOutline = await page.evaluate(() => {
      const el = document.querySelector('[data-sonner-toast]') as HTMLElement | null;
      if (!el) return 'none';
      return window.getComputedStyle(el).outlineStyle;
    });
    expect(toastOutline).not.toBe('none');

    // Pomodoro menu: open by keyboard, items >= 44px, visible focus outline, axe clean
    const pomoTrigger = page.getByTitle('Start Pomodoro');
    await pomoTrigger.focus();
    await page.keyboard.press('ArrowDown');
    const items = page.getByRole('menuitem');
    await expect(items).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      const box = await items.nth(i).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    const menuItemOutline = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      if (!active) return 'none';
      return window.getComputedStyle(active).outlineStyle;
    });
    expect(menuItemOutline).not.toBe('none');
    await assertNoAxeViolations(page, ['video']);
    await page.keyboard.press('Escape');

    // Quiz dialog: focus trap, 375x500 no horizontal overflow, axe clean
    await page.getByRole('button', { name: /^Leave$/i }).click();
    await expect(page.getByRole('dialog', { name: /Quick Post-Session Check/i })).toBeVisible();
    await assertFocusTrap(page);
    await assertNoAxeViolations(page, ['video']);

    await page.setViewportSize({ width: 375, height: 500 });
    await page.waitForTimeout(150);
    const quizOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(quizOverflow.scrollWidth).toBeLessThanOrEqual(quizOverflow.innerWidth);
    await page.setViewportSize(DESKTOP);

    // Browser Back with quiz open hides it; Forward brings it back
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.goForward();
    await expect(page.getByRole('dialog', { name: /Quick Post-Session Check/i })).toBeVisible();
  });

  test('Sidebar tooltip axe clean; Login tab focus outline; light/dark colorScheme parity', async ({
    page,
  }) => {
    // Login tab focus outline + light/dark colorScheme parity
    await page.setViewportSize(DESKTOP);
    await page.goto('/login');
    await expect(page.getByText('Welcome back')).toBeVisible();

    const loginTab = page.getByRole('tab', { name: /^Login$/i });
    await loginTab.focus();
    await page.keyboard.press('ArrowRight');
    const registerTab = page.getByRole('tab', { name: /^Register$/i });
    await expect(registerTab).toBeFocused();
    const tabOutline = await registerTab.evaluate((el) => window.getComputedStyle(el).outlineStyle);
    expect(tabOutline).not.toBe('none');

    // Light vs Dark OS colorScheme parity for body background and lilac button
    await page.emulateMedia({ colorScheme: 'light' });
    const lightColors = await page.evaluate(() => {
      const btn = document.querySelector('button[type="submit"]') as HTMLElement;
      return {
        bodyBg: window.getComputedStyle(document.body).backgroundColor,
        btnBg: window.getComputedStyle(btn).backgroundColor,
      };
    });

    await page.emulateMedia({ colorScheme: 'dark' });
    const darkColors = await page.evaluate(() => {
      const btn = document.querySelector('button[type="submit"]') as HTMLElement;
      return {
        bodyBg: window.getComputedStyle(document.body).backgroundColor,
        btnBg: window.getComputedStyle(btn).backgroundColor,
      };
    });

    expect(lightColors).toEqual(darkColors);

    // Log in and check Sidebar tooltip on keyboard focus is axe clean
    await page.keyboard.press('ArrowLeft');
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByPlaceholder('Minimum 8 characters').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await expect(page.getByText('Explore the Network')).toBeVisible();

    const dashboardBtn = page.locator('nav[aria-label="Primary navigation"] button', {
      hasText: 'Dashboard',
    });
    await waitForRouteTransition(page);
    await dashboardBtn.focus();
    await expect(page.getByRole('tooltip')).toBeVisible();
    await assertNoAxeViolations(page);
  });
});
