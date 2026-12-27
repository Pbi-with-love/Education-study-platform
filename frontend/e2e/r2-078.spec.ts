import { E2E_ORIGIN } from './helpers/origin';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { Room, TrendingTopic } from '@nexus/contracts';
import {
  fixtureLobby,
  fixturePreview,
  fixturePublicRoom,
  fixtureUser,
} from '../tests/helpers/fixtures';
import { waitForFiniteAnimations } from './helpers/animations';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const CORS_HEADERS = {
  'access-control-allow-origin': E2E_ORIGIN,
  'access-control-allow-credentials': 'true',
};

const DISCOVERY_ROOMS: Room[] = [
  {
    ...fixturePublicRoom,
    id: 'room-focus-empty',
    slug: 'quiet-anatomy-desk',
    title: 'Anatomy Chapter 4 — Quiet Lamp Desk',
    topic: 'Medicine',
    difficultyLevel: 'intermediate',
    roomType: 'focus',
    state: 'open',
    hostName: 'Linh Nguyen',
    participantCount: 0,
    maxCapacity: 8,
  },
  {
    ...fixturePublicRoom,
    id: 'room-discussion-occupied',
    slug: 'ielts-speaking-table',
    title: 'IELTS Speaking Practice & Feedback Table',
    topic: 'Languages',
    difficultyLevel: 'beginner',
    roomType: 'discussion',
    state: 'focusing',
    hostName: 'Maya Chen',
    participantCount: 1,
    maxCapacity: 6,
  },
  {
    ...fixturePublicRoom,
    id: 'room-chill-full',
    slug: 'lo-fi-calculus-cafe',
    title: 'Giải tích & Đại số tuyến tính — Phòng học buổi tối rất dài để kiểm tra xuống dòng',
    topic: 'Mathematics',
    difficultyLevel: 'advanced',
    roomType: 'chill',
    state: 'break',
    hostName: '',
    participantCount: 10,
    maxCapacity: 10,
  },
  {
    ...fixturePublicRoom,
    id: 'room-unknown-type',
    slug: 'systems-reading-circle',
    title: 'Distributed Systems Paper Circle',
    topic: 'Engineering',
    difficultyLevel: 'advanced',
    roomType: 'custom_internal_mode',
    state: 'open',
    hostName: 'Alex Rivera',
    participantCount: 4,
    maxCapacity: 10,
  },
];

const DISCOVERY_TOPICS: TrendingTopic[] = [
  { id: 't-1', name: 'Algorithms', category: 'programming', slug: 'algorithms', levelHint: 'intermediate', roomCount: 3, learnerCount: 24 },
  { id: 't-2', name: 'System Design', category: 'engineering', slug: 'system-design', levelHint: 'advanced', roomCount: 2, learnerCount: 18 },
  { id: 't-3', name: 'Giải tích nâng cao & Phương trình vi phân', category: 'mathematics', slug: 'calculus', levelHint: 'beginner', roomCount: 1, learnerCount: 1 },
  { id: 't-4', name: 'IELTS Listening', category: 'languages', slug: 'ielts-listening', levelHint: '', roomCount: 4, learnerCount: 12 },
  { id: 't-5', name: 'Organic Chemistry', category: 'science', slug: 'organic-chemistry', levelHint: 'intermediate', roomCount: 2, learnerCount: 9 },
  { id: 't-6', name: 'World History', category: 'humanities', slug: 'world-history', levelHint: 'beginner', roomCount: 1, learnerCount: 6 },
  { id: 't-7', name: 'Hidden Seventh Topic', category: 'general', slug: 'seventh', levelHint: '', roomCount: 1, learnerCount: 2 },
];

async function authenticateMock(page: Page) {
  await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify({ ok: true, accessToken: 'e2e-access-token', user: fixtureUser }),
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

async function installDiscoveryFixtures(page: Page, rooms = DISCOVERY_ROOMS, topics = DISCOVERY_TOPICS) {
  await page.route(/^http:\/\/127\.0\.0\.1:4999\/api\/rooms(?:\/[^/]+\/preview)?(?:\?.*)?$/, (route) => {
    if (route.request().method().toUpperCase() !== 'GET') {
      return route.fallback();
    }
    const url = new URL(route.request().url());
    if (/^\/api\/rooms\/[^/]+\/preview$/.test(url.pathname)) {
      const slug = url.pathname.split('/').at(-2) ?? 'lo-fi-calculus-cafe';
      const found = rooms.find((r) => r.slug === slug) ?? rooms[0];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify(
          fixturePreview({
            roomId: found.id,
            join: found.participantCount >= found.maxCapacity
              ? { allowed: false, code: 'ROOM_FULL' }
              : { allowed: true, code: null },
            preview: {
              slug: found.slug,
              title: found.title,
              topic: found.topic,
              roomType: found.roomType,
              hostName: found.hostName || 'Nexus member',
              participantCount: found.participantCount,
              maxCapacity: found.maxCapacity,
              state: found.state,
            },
          }),
        ),
      });
    }
    if (url.pathname === '/api/rooms') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify({ ...fixtureLobby, publicRooms: rooms, hasMore: false }),
      });
    }
    return route.fallback();
  });

  await page.route('http://127.0.0.1:4999/api/topics/trending', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify({ ok: true, topics }),
    }),
  );
}

test.describe('Spec 078 — Explore discovery cards & topic tiles', () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await installFakeSocketIo(page);
    await authenticateMock(page);
  });

  test('renders empty, occupied, full and unknown room types, supports keyboard preview on a full room without autojoin', async ({
    page,
  }) => {
    await installDiscoveryFixtures(page);
    await page.goto('/explore');
    await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();

    // Empty, singular occupied, full, and unknown room cues
    await expect(page.getByText(/Empty · 8 seats open/i)).toBeVisible();
    await expect(page.getByText(/1 of 6 person online/i)).toBeVisible();
    await expect(page.getByText(/5 seats open/i)).toBeVisible();
    await expect(page.getByText(/Full · Preview or watch silently/i)).toBeVisible();
    await expect(page.getByText(/Hosted by Nexus member · 10 of 10 people online/i)).toBeVisible();

    // Distinct atmospheres and no raw unknown type leaked
    await expect(page.locator('[data-slot="room-atmosphere"][data-room-type="focus"]')).toContainText('Quiet focus');
    await expect(page.locator('[data-slot="room-atmosphere"][data-room-type="discussion"]')).toContainText('Open discussion');
    await expect(page.locator('[data-slot="room-atmosphere"][data-room-type="chill"]')).toContainText('Relaxed chill');
    await expect(page.locator('[data-slot="room-atmosphere"][data-room-type="unknown"]')).toContainText('Study space');
    await expect(page.locator('body')).not.toContainText('custom_internal_mode');

    // Keyboard preview on full room opens /rooms/<slug> preview without autojoin
    const fullBtn = page.getByRole('button', {
      name: /View room Giải tích & Đại số tuyến tính/i,
    });
    await fullBtn.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/rooms\/lo-fi-calculus-cafe$/);
    await expect(page.getByText('Live Chat')).toHaveCount(0);
  });

  test('topic tiles enforce top-six limit, equal heights, matching variant, slug filter with page reset, and empty topics state', async ({
    page,
  }) => {
    await installDiscoveryFixtures(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/explore?page=2');
    await expect(page.getByRole('heading', { name: 'Trending Topics' })).toBeVisible();

    const topicCards = page.locator('section:has-text("Trending Topics") [data-slot="card"]');
    await expect(topicCards).toHaveCount(6);
    await expect(page.getByText('Hidden Seventh Topic')).toHaveCount(0);
    await expect(topicCards.nth(2)).toContainText('1 learner');
    await expect(topicCards.nth(2)).toContainText('1 room');

    // Equal-height cards per row at 1440
    const rects = await topicCards.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), height: Math.round(r.height) };
      }),
    );
    const rows: Array<typeof rects> = [];
    for (const r of rects) {
      const row = rows.find((g) => Math.abs(g[0].top - r.top) <= 8);
      if (row) row.push(r);
      else rows.push([r]);
    }
    for (const row of rows) {
      const heights = row.map((r) => r.height);
      expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
    }

    // Topic click applies slug and resets page
    await page.getByRole('button', { name: 'Find rooms for System Design' }).click();
    await expect(page).toHaveURL(/topic=system-design/);
    expect(new URL(page.url()).searchParams.get('page')).toBeNull();

    // Matching topics variant via search
    const searchInput = page.locator('header').getByPlaceholder('Search topics or rooms...');
    await searchInput.fill('ielts');
    await expect(page.getByRole('heading', { name: 'Matching Topics' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open study rooms for IELTS Listening' })).toBeVisible();

    // Empty topics state
    await installDiscoveryFixtures(page, DISCOVERY_ROOMS, []);
    await page.goto('/explore');
    await expect(
      page.getByText('No trending topics yet. Topics will appear as rooms are created.'),
    ).toBeVisible();
  });

  test('passes responsive layout, 44px touch targets at 375, and axe WCAG 2.1 AA across 1440, 1024 and 375', async ({
    page,
  }) => {
    await installDiscoveryFixtures(page);

    for (const { width, height } of [
      { width: 1440, height: 900 },
      { width: 1024, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto('/explore');
      await expect(page.getByRole('heading', { name: 'Study rooms' })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await waitForFiniteAnimations(page);

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth, `overflow at ${width}`).toBeLessThanOrEqual(overflow.innerWidth);

      if (width === 375) {
        const smallTargets = await page.evaluate(() => {
          const bad: string[] = [];
          for (const el of Array.from(document.querySelectorAll<HTMLElement>('button, a[href]'))) {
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
