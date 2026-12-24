import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  fixtureKnowledgeFeed,
  fixtureLobby,
  fixturePublicRoom,
  fixtureSkillTree,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../tests/helpers/fixtures';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const CORS_HEADERS = {
  'access-control-allow-origin': 'http://127.0.0.1:3100',
  'access-control-allow-credentials': 'true',
};

async function waitForFiniteAnimations(page: Page) {
  await page.evaluate(async () => {
    const running = document
      .getAnimations()
      .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity);
    await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
  });
}

async function waitForPageReady(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await waitForFiniteAnimations(page);
}

async function authenticateMock(page: Page, userOverride?: Partial<typeof fixtureUser>) {
  const user = { ...fixtureUser, ...userOverride };
  await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify({ ok: true, accessToken: 'e2e-access-token', user }),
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

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `${label}: scrollWidth=${scrollWidth} > innerWidth=${innerWidth}`).toBeLessThanOrEqual(
    innerWidth,
  );
}

async function assertNoAxeViolations(page: Page) {
  await waitForFiniteAnimations(page);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(
    results.violations,
    results.violations
      .map((v) => `${v.id} (${v.impact}): ${v.help} -> ${v.nodes.map((n) => n.html).join(' | ')}`)
      .join('\n'),
  ).toEqual([]);
}

async function assertTypeAndRadiusLimits(page: Page, label: string) {
  const result = await page.evaluate(() => {
    const fontSizes = new Set<number>();
    const smallTexts: string[] = [];
    const radii = new Set<number>();

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    let node: Node | null = walker.currentNode;
    while (node) {
      const el = node as HTMLElement;
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const hidden =
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        parseFloat(style.opacity) === 0 ||
        rect.width === 0 ||
        rect.height === 0 ||
        el.classList.contains('sr-only');

      if (!hidden) {
        // Check direct text nodes
        let hasDirectText = false;
        for (const child of Array.from(el.childNodes)) {
          if (child.nodeType === Node.TEXT_NODE && (child.textContent || '').trim().length > 0) {
            hasDirectText = true;
            break;
          }
        }
        if (hasDirectText) {
          const fs = Math.round(parseFloat(style.fontSize) * 10) / 10;
          fontSizes.add(fs);
          if (fs < 12) {
            smallTexts.push(`${fs}px: "${(el.textContent || '').trim().slice(0, 40)}"`);
          }
        }

        // Check computed border radius for elements with visible background or border
        const hasBg = style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent';
        const hasBorder = parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== 'none';
        if (hasBg || hasBorder) {
          const r = Math.round(parseFloat(style.borderTopLeftRadius));
          const minDim = Math.min(rect.width, rect.height);
          const isFull = r >= 999 || (minDim > 0 && r >= Math.floor(minDim / 2));
          if (r > 0 && !isFull) {
            radii.add(r);
          }
        }
      }
      node = walker.nextNode();
    }

    return {
      fontSizes: Array.from(fontSizes).sort((a, b) => a - b),
      smallTexts,
      radii: Array.from(radii).sort((a, b) => a - b),
    };
  });

  expect(result.smallTexts, `${label}: text under 12px`).toEqual([]);
  expect(
    result.fontSizes.length,
    `${label}: too many font sizes (${result.fontSizes.join(', ')})`,
  ).toBeLessThanOrEqual(6);
  expect(
    result.radii.length,
    `${label}: too many non-full radii (${result.radii.join(', ')})`,
  ).toBeLessThanOrEqual(3);
}

async function assertGradientsAndNoBlur(page: Page, label: string) {
  const result = await page.evaluate(() => {
    const unmarkedGradients: string[] = [];
    const bgClipText: string[] = [];
    const blurEls: string[] = [];
    const nonMarkGradientNames = new Set<string>();

    const all = Array.from(document.querySelectorAll<HTMLElement>('*'));
    for (const el of all) {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        parseFloat(style.opacity) === 0 ||
        rect.width === 0 ||
        rect.height === 0
      ) {
        continue;
      }

      if (style.backgroundImage && style.backgroundImage.includes('gradient')) {
        const holder = el.closest('[data-gradient]');
        if (!holder) {
          unmarkedGradients.push(el.outerHTML.slice(0, 120));
        } else {
          const name = holder.getAttribute('data-gradient') || 'unknown';
          if (name !== 'mark') {
            nonMarkGradientNames.add(name);
          }
        }
      }

      const clip = style.backgroundClip || style.webkitBackgroundClip;
      if (clip === 'text') {
        bgClipText.push(el.outerHTML.slice(0, 120));
      }

      if (style.backdropFilter && style.backdropFilter !== 'none') {
        blurEls.push(`backdrop-filter:${style.backdropFilter} on ${el.outerHTML.slice(0, 100)}`);
      }
      if (style.filter && style.filter.includes('blur')) {
        blurEls.push(`filter:${style.filter} on ${el.outerHTML.slice(0, 100)}`);
      }
    }

    return {
      unmarkedGradients,
      nonMarkCount: nonMarkGradientNames.size,
      bgClipText,
      blurEls,
    };
  });

  expect(result.unmarkedGradients, `${label}: gradient outside [data-gradient]`).toEqual([]);
  expect(result.nonMarkCount, `${label}: more than 1 non-mark gradient`).toBeLessThanOrEqual(1);
  expect(result.bgClipText, `${label}: background-clip: text found`).toEqual([]);
  expect(result.blurEls, `${label}: blur or backdrop-filter found`).toEqual([]);
}

async function assertAtMostOnePrimaryButton(page: Page, label: string) {
  const count = await page.evaluate(() => {
    const btns = Array.from(
      document.querySelectorAll<HTMLElement>('[data-slot="button"][data-variant="default"]'),
    );
    return btns.filter((el) => {
      if (el.closest('[role="dialog"]')) return false;
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        parseFloat(style.opacity) > 0 &&
        rect.width > 0 &&
        rect.height > 0
      );
    }).length;
  });
  expect(count, `${label}: more than one visible primary button`).toBeLessThanOrEqual(1);
}

async function assertMinTargets375(page: Page, label: string) {
  const problems = await page.evaluate(() => {
    const bad: string[] = [];
    const els = Array.from(
      document.querySelectorAll<HTMLElement>('button, a[href], input, textarea, select'),
    );
    for (const el of els) {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        parseFloat(style.opacity) === 0 ||
        rect.width === 0 ||
        rect.height === 0 ||
        el.classList.contains('sr-only')
      ) {
        continue;
      }
      if (rect.width < 43.5 || rect.height < 43.5) {
        const name = (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40);
        bad.push(`${el.tagName} "${name}" (${rect.width.toFixed(1)}x${rect.height.toFixed(1)})`);
      }
    }
    return bad;
  });
  expect(problems, `${label}: interactive targets smaller than 44x44 at 375px`).toEqual([]);
}

async function assertTopbarClean(page: Page, width: number) {
  const result = await page.evaluate(() => {
    const header = document.querySelector('header');
    if (!header) return { overlaps: ['missing header'], h1Cut: false };

    const visibleItems: Array<{ desc: string; rect: DOMRect }> = [];
    const candidates = header.querySelectorAll<HTMLElement>('h1, button, input, img');
    for (const el of Array.from(candidates)) {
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
      visibleItems.push({
        desc: `${el.tagName}:${(el.getAttribute('aria-label') || el.textContent || el.id).trim().slice(0, 30)}`,
        rect,
      });
    }

    const overlaps: string[] = [];
    for (let i = 0; i < visibleItems.length; i++) {
      for (let j = i + 1; j < visibleItems.length; j++) {
        const a = visibleItems[i];
        const b = visibleItems[j];
        // Ignore clear-search button inside search wrapper overlapping input
        if (
          (a.desc.startsWith('INPUT:') && b.desc.includes('Clear search')) ||
          (b.desc.startsWith('INPUT:') && a.desc.includes('Clear search'))
        ) {
          continue;
        }
        const xOverlap = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
        const yOverlap = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
        if (xOverlap > 1 && yOverlap > 1) {
          overlaps.push(`${a.desc} overlaps ${b.desc}`);
        }
      }
    }

    const h1 = header.querySelector('h1');
    let h1Cut = false;
    if (h1) {
      h1Cut = h1.scrollWidth > h1.clientWidth + 1 || h1.scrollHeight > h1.clientHeight + 1;
    }

    return { overlaps, h1Cut };
  });

  expect(result.overlaps, `Topbar overlaps at ${width}px`).toEqual([]);
  if (width === 375) {
    expect(result.h1Cut, 'Topbar h1 is cut at 375px').toBe(false);
  }
}

async function assertRowCardsAligned(page: Page, selector: string, label: string) {
  const locator = page.locator(selector);
  expect(await locator.count(), `${label}: locator ${selector} matched 0 elements`).toBeGreaterThan(0);
  const rects = await locator.evaluateAll((els) => {
    return els
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), height: Math.round(r.height), width: Math.round(r.width) };
      })
      .filter((r) => r.width > 0 && r.height > 0);
  });

  expect(rects.length, `${label}: expected cards matching ${selector}`).toBeGreaterThanOrEqual(2);

  // Group cards by row (same top within 8px)
  const rows: Array<typeof rects> = [];
  for (const r of rects) {
    const row = rows.find((group) => Math.abs(group[0].top - r.top) <= 8);
    if (row) row.push(r);
    else rows.push([r]);
  }

  for (const row of rows) {
    if (row.length < 2) continue;
    const minTop = Math.min(...row.map((r) => r.top));
    const maxTop = Math.max(...row.map((r) => r.top));
    const minH = Math.min(...row.map((r) => r.height));
    const maxH = Math.max(...row.map((r) => r.height));
    expect(maxTop - minTop, `${label}: row tops differ (${JSON.stringify(row)})`).toBeLessThanOrEqual(1);
    expect(maxH - minH, `${label}: row heights differ (${JSON.stringify(row)})`).toBeLessThanOrEqual(1);
  }
}

test.describe('Redesign invariants (Spec 031b)', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('no request to Google font hosts across public and app routes', async ({ page }) => {
    const fontRequests: string[] = [];
    page.on('request', (req) => {
      if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(req.url())) {
        fontRequests.push(req.url());
      }
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.goto('/login');
    await expect(page.getByText('Welcome back')).toBeVisible();

    await authenticateMock(page);
    await page.goto('/explore');
    await expect(page.getByText('Explore the Network')).toBeVisible();

    expect(fontRequests).toEqual([]);
  });

  test('Landing, Login, Register, 404: overflow, type/radius, gradients/blur, H2, M2, feature alignment', async ({
    page,
  }) => {
    const routes: Array<{ path: string; readyText: RegExp | string; checkFeatures?: boolean }> = [
      { path: '/', readyText: /THE NEXUS OF/i, checkFeatures: true },
      { path: '/login', readyText: 'Welcome back' },
      { path: '/register', readyText: 'Create your identity' },
      { path: '/nope', readyText: 'Page not found' },
    ];

    for (const r of routes) {
      for (const width of [1440, 1024, 768, 375]) {
        const height = width === 375 ? 812 : width === 768 ? 1024 : 900;
        await page.setViewportSize({ width, height });
        await page.goto(r.path);
        await expect(page.getByText(r.readyText).first()).toBeVisible();
        await waitForPageReady(page);
        await assertNoHorizontalOverflow(page, `${r.path}@${width}`);

        if (width === 1440) {
          await assertTypeAndRadiusLimits(page, `${r.path}@1440`);
          await assertGradientsAndNoBlur(page, `${r.path}@1440`);
          await assertAtMostOnePrimaryButton(page, `${r.path}@1440`);
          if (r.checkFeatures) {
            await assertRowCardsAligned(page, '#features [data-slot="card"]', 'Landing features');
          }
        }
        if (width === 375) {
          await assertMinTargets375(page, `${r.path}@375`);
        }
      }
    }
  });

  test('Explore, Dashboard, Profile: overflow, topbar, H2/H3/M2, type/radius, gradients, shared left edge, nav dedup, card alignment', async ({
    page,
  }) => {
    await authenticateMock(page);

    const pages = [
      { path: '/explore', title: 'Explore the Network' },
      { path: '/dashboard', title: 'Weekly Wrap' },
      { path: '/profile', title: 'Alex Rivera' },
    ] as const;

    const titleLeftEdges: number[] = [];

    for (const p of pages) {
      for (const width of [1440, 1024, 768, 375]) {
        const height = width === 375 ? 812 : width === 768 ? 1024 : 900;
        await page.setViewportSize({ width, height });
        await page.goto(p.path);
        await expect(page.locator('[role="main"]').getByText(p.title).first()).toBeVisible();
        await waitForPageReady(page);

        await assertNoHorizontalOverflow(page, `${p.path}@${width}`);

        if (width === 375 || width === 768 || width === 1024) {
          await assertTopbarClean(page, width);
        }

        // Exactly one visible "Go to Landing" and one visible log-out button at every width
        if (width === 1440 || width === 768 || width === 375) {
          const navCounts = await page.evaluate(() => {
            const isVis = (el: Element) => {
              const s = window.getComputedStyle(el);
              const r = el.getBoundingClientRect();
              return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
            };
            const landing = Array.from(document.querySelectorAll('button[aria-label="Go to Landing"]')).filter(isVis).length;
            const logout = Array.from(
              document.querySelectorAll('button[aria-label="Log out"], button[aria-label="Logout"]'),
            ).filter(isVis).length;
            return { landing, logout };
          });
          expect(navCounts.landing, `${p.path}@${width}: visible Go to Landing count`).toBe(1);
          expect(navCounts.logout, `${p.path}@${width}: visible Log out count`).toBe(1);
        }

        if (width === 1440) {
          await assertTypeAndRadiusLimits(page, `${p.path}@1440`);
          await assertGradientsAndNoBlur(page, `${p.path}@1440`);
          await assertAtMostOnePrimaryButton(page, `${p.path}@1440`);

          // H3 at 1440: first section starts at y <= 208
          const firstSectionTop = await page.evaluate(() => {
            const main = document.querySelector('[role="main"]');
            const section = main?.querySelector('section');
            return section ? section.getBoundingClientRect().top : 9999;
          });
          expect(firstSectionTop, `${p.path}@1440 H3 first section top`).toBeLessThanOrEqual(208);

          // Shared left edge of page title (h2)
          const h2Left = await page.evaluate(() => {
            const main = document.querySelector('[role="main"]');
            const h2 = main?.querySelector('h2');
            return h2 ? Math.round(h2.getBoundingClientRect().left) : -1;
          });
          expect(h2Left, `${p.path}@1440 h2 left`).toBeGreaterThan(0);
          titleLeftEdges.push(h2Left);

          if (p.path === '/explore') {
            await assertRowCardsAligned(page, 'section:has-text("Trending Topics") [data-slot="card"]', 'Explore topics');
          }
          if (p.path === '/dashboard') {
            await assertRowCardsAligned(page, 'section:has-text("Study Velocity") [data-slot="card"]', 'Dashboard focus & chart');
          }
          if (p.path === '/profile') {
            await assertRowCardsAligned(page, 'section:has-text("Achievements") [data-slot="achievement-tile"]', 'Profile achievements');
          }
        }

        if (width === 375) {
          await assertMinTargets375(page, `${p.path}@375`);
          // H3 at 375: first section starts at y <= 200
          const firstSectionTop = await page.evaluate(() => {
            const main = document.querySelector('[role="main"]');
            const section = main?.querySelector('section');
            return section ? section.getBoundingClientRect().top : 9999;
          });
          expect(firstSectionTop, `${p.path}@375 H3 first section top`).toBeLessThanOrEqual(200);
        }
      }
    }

    // Left edge of page title is the same on Explore, Dashboard, Profile (to 1px)
    const minLeft = Math.min(...titleLeftEdges);
    const maxLeft = Math.max(...titleLeftEdges);
    expect(maxLeft - minLeft, `Page title left edges differ: ${titleLeftEdges.join(', ')}`).toBeLessThanOrEqual(1);
  });

  test('Edit dialog is opaque and dialog + open menu stay inside 375px screen', async ({ page }) => {
    await authenticateMock(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/profile');
    await expect(page.getByRole('button', { name: /Edit Neural Profile/i })).toBeVisible();

    await page.getByRole('button', { name: /Edit Neural Profile/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const dialogInfo = await dialog.evaluate((el) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        bg: style.backgroundColor,
        left: rect.left,
        right: rect.right,
        width: rect.width,
        innerWidth: window.innerWidth,
      };
    });

    // Opaque: rgb(...) without alpha or rgba(..., 1)
    expect(dialogInfo.bg).not.toMatch(/rgba\([^)]*,\s*0(?:\.\d+)?\)/);
    expect(dialogInfo.left).toBeGreaterThanOrEqual(0);
    expect(dialogInfo.right).toBeLessThanOrEqual(dialogInfo.innerWidth + 1);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Open menu in room stays inside 375px screen
    await page.goto('/rooms');
    await expect(page.getByText('Create a new room')).toBeVisible();
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByTitle('Start Pomodoro')).toBeVisible();
    await page.getByTitle('Start Pomodoro').click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const menuBox = await menu.boundingBox();
    expect(menuBox).not.toBeNull();
    expect(menuBox!.x).toBeGreaterThanOrEqual(0);
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(376);
  });

  test('long data causes no sideways scrolling, and empty/long/error/new-user states are axe clean', async ({
    page,
  }) => {
    await authenticateMock(page, {
      displayName: 'Nguyen Thi Phuong Thao Extended UserName',
    });

    // 1. Explore empty -> axe clean
    await page.route('http://127.0.0.1:4999/api/rooms', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify({ ok: true, publicRooms: [], history: [] }) }),
    );
    await page.route('http://127.0.0.1:4999/api/topics/trending', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify({ ok: true, topics: [] }) }),
    );
    await page.route('http://127.0.0.1:4999/api/rooms/knowledge-feed', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify({ ok: true, feed: [] }) }),
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/explore');
    await expect(page.getByText(/No public rooms right now/i).first()).toBeVisible();
    await assertNoAxeViolations(page);

    // 2. Explore long -> no overflow at 375/768/1024/1440 + axe clean
    const longTitle = 'A'.repeat(160);
    await page.route('http://127.0.0.1:4999/api/rooms', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ...fixtureLobby,
          publicRooms: [
            { ...fixturePublicRoom, id: 'room-long', title: longTitle },
            { ...fixturePublicRoom, id: 'room-vi', title: 'Cấu trúc dữ liệu và giải thuật nâng cao' },
          ],
        }),
      }),
    );
    await page.route('http://127.0.0.1:4999/api/topics/trending', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify(fixtureTrendingTopics) }),
    );
    await page.route('http://127.0.0.1:4999/api/rooms/knowledge-feed', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify(fixtureKnowledgeFeed) }),
    );

    for (const width of [1440, 1024, 768, 375]) {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await page.goto('/explore');
      await expect(page.getByText(longTitle).first()).toBeVisible();
      await assertNoHorizontalOverflow(page, `explore-long@${width}`);
    }
    await assertNoAxeViolations(page);

    // 3. Explore error -> axe clean
    await page.route('http://127.0.0.1:4999/api/rooms', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify({ ok: false, message: 'Server error' }) }),
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/explore');
    await expect(page.getByText(/Failed to load explore data/i)).toBeVisible();
    await assertNoAxeViolations(page);

    // 4. Dashboard new user -> axe clean
    await page.route('http://127.0.0.1:4999/api/users/metrics', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({ ok: true, weeklyMinutes: [], totalMinutes: 0, focusMinutes: 0, roomsJoined: 0, currentStreak: 0 }),
      }),
    );
    await page.route('http://127.0.0.1:4999/api/users/skill-tree', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify({ ok: true, skills: [] }) }),
    );
    await page.route('http://127.0.0.1:4999/api/users/last-session', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify({ ok: true, room: null }) }),
    );
    await page.goto('/dashboard');
    await expect(page.getByText('Weekly Wrap')).toBeVisible();
    await assertNoAxeViolations(page);

    // 5. Profile new user -> axe clean
    await page.route('http://127.0.0.1:4999/api/users/profile', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ...fixtureUserProfile,
          user: { ...fixtureUserProfile.user, level: 1, reputationScore: '0.00' },
          stats: { roomsJoined: 0, messagesSent: 0, achievementCount: 0 },
          achievements: [],
        }),
      }),
    );
    await page.route('http://127.0.0.1:4999/api/users/achievements', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify({ ok: true, achievements: [] }) }),
    );
    await page.route('http://127.0.0.1:4999/api/users/feed', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: JSON.stringify({ ok: true, feed: [] }) }),
    );
    await page.goto('/profile');
    await expect(page.getByRole('button', { name: /Edit Neural Profile/i })).toBeVisible();
    await assertNoAxeViolations(page);

    // Keep unused fixture imports referenced for TS strictness
    expect(fixtureSkillTree.ok && fixtureUserMetrics.ok && fixtureUserAchievements.ok && fixtureUserFeed.ok).toBe(true);
  });
});
