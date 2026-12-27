import { E2E_ORIGIN } from './helpers/origin';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { AuthUser } from '@nexus/contracts';
import { fixtureUser } from '../tests/helpers/fixtures';
import { waitForFiniteAnimations } from './helpers/animations';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const CORS_HEADERS = {
  'access-control-allow-origin': E2E_ORIGIN,
  'access-control-allow-credentials': 'true',
};

const HEALTHY_AVATAR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#322F2B"/><circle cx="32" cy="24" r="12" fill="#F0DDA8"/><rect x="16" y="40" width="32" height="18" rx="9" fill="#F0DDA8"/></svg>';

async function installSessionUser(page: Page, getUser: () => AuthUser) {
  await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify({ ok: true, accessToken: 'e2e-access-token', user: getUser() }),
    }),
  );
  await page.route('http://127.0.0.1:4999/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify({ ok: true, user: getUser() }),
    }),
  );
  await page.route('http://127.0.0.1:4999/api/auth/login', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify({ ok: true, accessToken: 'e2e-access-token', user: getUser() }),
    }),
  );
}

test.describe('Spec 080 — Topbar avatar local fallback', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('shows legible local initials on failed avatar request with no broken img, no repeated requests, and no external fallback', async ({
    page,
  }) => {
    let brokenRequests = 0;
    let dicebearRequests = 0;

    await page.route('https://api.dicebear.com/**', (route) => {
      dicebearRequests += 1;
      return route.abort('failed');
    });

    await page.route('http://127.0.0.1:4999/avatars/alice-broken.png', (route) => {
      brokenRequests += 1;
      return route.abort('failed');
    });

    const alice: AuthUser = {
      ...fixtureUser,
      id: 'user-alice',
      displayName: 'Alice Tran',
      username: 'alice_wave4',
      avatarUrl: 'http://127.0.0.1:4999/avatars/alice-broken.png',
    };
    await installSessionUser(page, () => alice);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/explore');
    await expect(page.getByRole('heading', { name: 'Explore the Network' })).toBeVisible();

    const avatar = page.locator('header [data-slot="topbar-avatar"]');
    await expect(avatar).toBeVisible();

    const fallback = avatar.getByRole('img', { name: 'Account avatar' });
    await expect(fallback).toBeVisible();
    await expect(fallback).toHaveAttribute('data-fallback-kind', 'initials');
    await expect(fallback).toHaveText('AT');

    // No broken <img> left behind, no clipped alt text
    await expect(avatar.locator('img')).toHaveCount(0);
    await expect(avatar).not.toContainText(/avat/i);

    // Exact 40x40 circular dimensions preserved
    const box = await avatar.boundingBox();
    expect(box).not.toBeNull();
    expect(Math.round(box!.width)).toBe(40);
    expect(Math.round(box!.height)).toBe(40);

    // Wait briefly and verify no retry storm and zero external dicebear requests
    await page.waitForTimeout(300);
    expect(brokenRequests).toBe(1);
    expect(dicebearRequests).toBe(0);

    const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(
      axe.violations,
      axe.violations.map((v) => `${v.id}: ${v.help}`).join('\n'),
    ).toEqual([]);
  });

  test('recovers when avatar URL changes, resets cleanly on account switch, and supports non-Latin and blank names', async ({
    page,
  }) => {
    let activeUser: AuthUser = {
      ...fixtureUser,
      id: 'user-alice',
      displayName: 'Alice Tran',
      username: 'alice_wave4',
      avatarUrl: 'http://127.0.0.1:4999/avatars/alice-fail.png',
    };

    await page.route('http://127.0.0.1:4999/avatars/alice-fail.png', (route) =>
      route.fulfill({ status: 404, body: 'Not found' }),
    );
    await page.route('http://127.0.0.1:4999/avatars/alice-healthy.svg', (route) =>
      route.fulfill({ status: 200, contentType: 'image/svg+xml', body: HEALTHY_AVATAR_SVG }),
    );
    await page.route('http://127.0.0.1:4999/avatars/minh-fail.png', (route) =>
      route.abort('failed'),
    );

    await installSessionUser(page, () => activeUser);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/explore');

    const avatar = page.locator('header [data-slot="topbar-avatar"]');
    await expect(avatar.getByRole('img', { name: 'Account avatar' })).toHaveText('AT');
    await expect(avatar.locator('img')).toHaveCount(0);

    // 1. Recovery: update avatarUrl to a healthy asset and reload session
    activeUser = {
      ...activeUser,
      avatarUrl: 'http://127.0.0.1:4999/avatars/alice-healthy.svg',
    };
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Explore the Network' })).toBeVisible();

    const healthyImg = avatar.locator('img');
    await expect(healthyImg).toBeVisible();
    await expect(healthyImg).toHaveAttribute('alt', 'Account avatar');
    const imgState = await healthyImg.evaluate((el: HTMLImageElement) => ({
      complete: el.complete,
      naturalWidth: el.naturalWidth,
      width: Math.round(el.getBoundingClientRect().width),
      height: Math.round(el.getBoundingClientRect().height),
    }));
    expect(imgState.complete).toBe(true);
    expect(imgState.naturalWidth).toBeGreaterThan(0);
    expect(imgState.width).toBe(40);
    expect(imgState.height).toBe(40);

    // 2. Account switch via Logout -> Login as non-Latin user with failing avatar
    activeUser = {
      ...fixtureUser,
      id: 'user-minh',
      email: 'minh@example.com',
      displayName: 'Nguyễn Minh',
      username: 'minh_study',
      avatarUrl: 'http://127.0.0.1:4999/avatars/minh-fail.png',
    };
    await page
      .getByRole('navigation', { name: 'Primary navigation', exact: true })
      .getByRole('button', { name: 'Log out', exact: true })
      .click();
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole('button', { name: /^Login$/i }).click();
    await page.getByPlaceholder('you@example.com').fill('minh@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: /Sign in/i }).click();

    await expect(page.getByRole('heading', { name: 'Explore the Network' })).toBeVisible();
    await expect(avatar.locator('img')).toHaveCount(0);
    const minhFallback = avatar.getByRole('img', { name: 'Account avatar' });
    await expect(minhFallback).toHaveAttribute('data-fallback-kind', 'initials');
    await expect(minhFallback).toHaveText('NM');
    await expect(avatar).not.toContainText('AT');

    // 3. Blank name + null avatarUrl -> neutral fallback
    activeUser = {
      ...fixtureUser,
      id: 'user-blank',
      displayName: '   ',
      username: '   ',
      avatarUrl: null,
    };
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Explore the Network' })).toBeVisible();
    const neutralFallback = avatar.getByRole('img', { name: 'Account avatar' });
    await expect(neutralFallback).toHaveAttribute('data-fallback-kind', 'neutral');
    await expect(avatar.locator('img')).toHaveCount(0);
  });

  test('keeps desktop layout and mobile navigation unchanged across 1440, 1024 and 375 with axe WCAG 2.1 AA clean', async ({
    page,
  }) => {
    await page.route('http://127.0.0.1:4999/avatars/alice-broken.png', (route) =>
      route.abort('failed'),
    );

    const alice: AuthUser = {
      ...fixtureUser,
      id: 'user-alice',
      displayName: 'Alice Tran',
      username: 'alice_wave4',
      avatarUrl: 'http://127.0.0.1:4999/avatars/alice-broken.png',
    };
    await installSessionUser(page, () => alice);

    for (const { width, height } of [
      { width: 1440, height: 900 },
      { width: 1024, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto('/explore');
      await expect(page.getByRole('heading', { name: 'Explore the Network' })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await waitForFiniteAnimations(page);

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth, `overflow at ${width}`).toBeLessThanOrEqual(overflow.innerWidth);

      const avatar = page.locator('header [data-slot="topbar-avatar"]');
      if (width >= 640) {
        await expect(avatar).toBeVisible();
        await expect(avatar.getByRole('img', { name: 'Account avatar' })).toHaveText('AT');
        const box = await avatar.boundingBox();
        expect(Math.round(box!.width)).toBe(40);
        expect(Math.round(box!.height)).toBe(40);
      } else {
        await expect(avatar).toBeHidden();
        // Mobile topbar actions and bottom navigation remain intact with >= 44px targets
        await expect(page.locator('header').getByRole('button', { name: 'Go to Landing' })).toBeVisible();
        await expect(page.locator('header').getByRole('button', { name: 'Logout' })).toBeVisible();

        const smallTargets = await page.evaluate(() => {
          const bad: string[] = [];
          for (const el of Array.from(document.querySelectorAll<HTMLElement>('header button, nav button, nav a[href]'))) {
            const s = window.getComputedStyle(el);
            const r = el.getBoundingClientRect();
            if (s.display === 'none' || s.visibility === 'hidden' || r.width === 0 || r.height === 0) continue;
            if (r.width < 43.5 || r.height < 43.5) {
              bad.push(`${el.tagName}:${(el.getAttribute('aria-label') || el.textContent || '').trim()} (${r.width.toFixed(1)}x${r.height.toFixed(1)})`);
            }
          }
          return bad;
        });
        expect(smallTargets).toEqual([]);
      }

      const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(
        axe.violations,
        axe.violations.map((v) => `${v.id}: ${v.help}`).join('\n'),
      ).toEqual([]);
    }
  });
});
