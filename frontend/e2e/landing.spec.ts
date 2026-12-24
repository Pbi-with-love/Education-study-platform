import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 375, height: 812 };
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const SCREENSHOT_DIR = path.resolve(process.cwd(), '../artifacts/screenshots/031');

async function waitForLandingReady(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForFunction(() => {
    const h1 = document.querySelector('main h1');
    if (!h1 || !h1.parentElement) return false;
    return parseFloat(window.getComputedStyle(h1.parentElement).opacity) === 1;
  });
}

async function assertNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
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

async function assertMinTargetHeight(page: Page, minHeight = 44) {
  const smallButtons = await page.evaluate((min) => {
    const problems: string[] = [];
    for (const btn of Array.from(document.querySelectorAll('button'))) {
      const style = window.getComputedStyle(btn);
      const rect = btn.getBoundingClientRect();
      if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0) {
        continue;
      }
      if (rect.height < min) {
        problems.push(`${(btn.textContent || '').trim()} (${rect.height.toFixed(1)}px)`);
      }
    }
    return problems;
  }, minHeight);
  expect(smallButtons, `Buttons shorter than ${minHeight}px: ${smallButtons.join(', ')}`).toEqual([]);
}

test.describe('Landing page honest content & quality (Spec 031)', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('1440px and 375px: axe, no overflow, no unsplash, 44px targets, screenshots', async ({ page }) => {
    const unsplashRequests: string[] = [];
    page.on('request', (req) => {
      if (/images\.unsplash\.com/i.test(req.url())) {
        unsplashRequests.push(req.url());
      }
    });

    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    await waitForLandingReady(page);

    await assertNoAxeViolations(page);
    await assertNoHorizontalOverflow(page);
    await assertMinTargetHeight(page, 44);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'landing-e2e-1440.png'),
      fullPage: true,
    });

    await page.setViewportSize(MOBILE);
    await waitForLandingReady(page);

    await assertNoAxeViolations(page);
    await assertNoHorizontalOverflow(page);
    await assertMinTargetHeight(page, 44);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'landing-e2e-375.png'),
      fullPage: true,
    });

    expect(unsplashRequests).toEqual([]);
  });

  test('Tab reaches every button in page order with a visible outline', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    await waitForLandingReady(page);

    const expectedButtons = await page.evaluate(() => {
      const list: { index: number; label: string }[] = [];
      let idx = 0;
      for (const btn of Array.from(document.querySelectorAll('button'))) {
        const style = window.getComputedStyle(btn);
        const rect = btn.getBoundingClientRect();
        if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0) {
          continue;
        }
        btn.setAttribute('data-e2e-tab-idx', String(idx));
        list.push({
          index: idx,
          label: (btn.getAttribute('aria-label') || btn.textContent || '').trim(),
        });
        idx++;
      }
      return list;
    });

    expect(expectedButtons.length).toBeGreaterThan(0);

    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });

    const visitedIndices: number[] = [];
    const missingOutline: string[] = [];

    for (let step = 0; step < expectedButtons.length + 10; step++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body || el === document.documentElement) return null;
        const tabIdx = el.getAttribute('data-e2e-tab-idx');
        const style = window.getComputedStyle(el);
        const hasOutline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
        const hasBoxShadow = style.boxShadow !== 'none';
        return {
          tabIdx: tabIdx !== null ? Number(tabIdx) : null,
          hasVisibleFocus: hasOutline || hasBoxShadow,
          label: (el.getAttribute('aria-label') || el.textContent || '').trim(),
        };
      });

      if (!info) continue;
      if (info.tabIdx !== null) {
        if (visitedIndices.includes(info.tabIdx)) break;
        visitedIndices.push(info.tabIdx);
        if (!info.hasVisibleFocus) {
          missingOutline.push(info.label);
        }
        if (visitedIndices.length === expectedButtons.length) break;
      }
    }

    expect(visitedIndices).toEqual(expectedButtons.map((b) => b.index));
    expect(missingOutline).toEqual([]);
  });

  test('no running animation under prefers-reduced-motion: reduce', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    await waitForLandingReady(page);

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

    expect(runningAnimations).toEqual([]);
  });
});
