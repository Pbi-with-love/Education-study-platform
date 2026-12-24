import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  fixtureJoinResponse,
  fixtureKnowledgeFeed,
  fixtureLobby,
  fixturePublicRoom,
  fixtureSkillTree,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserProfile,
} from '../tests/helpers/fixtures';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';

const SHOTS_DIR = process.env.SHOTS_DIR
  ? path.resolve(process.cwd(), process.env.SHOTS_DIR)
  : '';
const SHOTS_ONLY = process.env.SHOTS_ONLY
  ? new Set(process.env.SHOTS_ONLY.split(',').map((s) => s.trim()).filter(Boolean))
  : null;
const SHOTS_DIRECTION = process.env.SHOTS_DIRECTION || '';
const SHOTS_PREFIX = process.env.SHOTS_PREFIX || '';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 768, height: 1024 },
  { width: 375, height: 812 },
] as const;

const CORS_HEADERS = {
  'access-control-allow-origin': 'http://127.0.0.1:3100',
  'access-control-allow-credentials': 'true',
};

function jsonRoute(page: Page, urlPattern: string, status: number, body: unknown) {
  return page.route(urlPattern, (route) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      headers: CORS_HEADERS,
      body: JSON.stringify(body),
    }),
  );
}

async function authenticateMock(page: Page, userOverride?: Partial<typeof fixtureUser>) {
  const user = { ...fixtureUser, ...userOverride };
  await jsonRoute(page, 'http://127.0.0.1:4999/api/auth/refresh', 200, {
    ok: true,
    accessToken: 'e2e-access-token',
    user,
  });
  await jsonRoute(page, 'http://127.0.0.1:4999/api/auth/me', 200, {
    ok: true,
    user,
  });
}

async function disableAnimations(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((dir) => {
    if (dir) {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.setAttribute('data-direction', dir);
      });
    }
  }, SHOTS_DIRECTION);
}

async function waitStable(page: Page) {
  await page.addStyleTag({
    content:
      '*, *::before, *::after { animation-duration: 0s !important; transition-duration: 0s !important; } video { height: 280px !important; }',
  });
  if (SHOTS_DIRECTION) {
    await page.evaluate((dir) => {
      document.documentElement.setAttribute('data-direction', dir);
    }, SHOTS_DIRECTION);
  }
  await page.evaluate(() => document.fonts.ready);
}

async function saveHtmlSnapshot(page: Page, screenName: string) {
  const htmlDir = path.join(SHOTS_DIR, 'html');
  fs.mkdirSync(htmlDir, { recursive: true });
  const html = await page.evaluate(() => {
    const cssChunks: string[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) {
          cssChunks.push(rule.cssText);
        }
      } catch {
        // Skip cross-origin sheets if any exist on the old look
      }
    }
    const clone = document.documentElement.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('script, link[rel="stylesheet"], style').forEach((el) => el.remove());
    const styleEl = document.createElement('style');
    styleEl.textContent = cssChunks.join('\n');
    clone.querySelector('head')?.appendChild(styleEl);
    return `<!doctype html>\n${clone.outerHTML}`;
  });
  fs.writeFileSync(path.join(htmlDir, `${SHOTS_PREFIX}${screenName}.html`), html, 'utf8');
}

async function captureSizes(
  page: Page,
  screenName: string,
  fullPage: boolean,
  onResize?: (width: number) => Promise<void>,
) {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  for (const size of SIZES) {
    await page.setViewportSize(size);
    if (onResize) await onResize(size.width);
    await waitStable(page);
    await page.screenshot({
      path: path.join(SHOTS_DIR, `${SHOTS_PREFIX}${screenName}-${size.width}.png`),
      fullPage,
      animations: 'disabled',
    });
    if (size.width === 1440) {
      await saveHtmlSnapshot(page, screenName);
    }
  }
}

function shouldRun(name: string): boolean {
  return !SHOTS_ONLY || SHOTS_ONLY.has(name);
}

test.describe('Screenshots capture (Spec 031b)', () => {
  test.skip(!SHOTS_DIR, 'Set SHOTS_DIR to capture screenshots');

  test.beforeEach(async ({ page }) => {
    await disableAnimations(page);
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  test('landing', async ({ page }) => {
    test.skip(!shouldRun('landing'));
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await captureSizes(page, 'landing', true);
  });

  test('landing-in', async ({ page }) => {
    test.skip(!shouldRun('landing-in'));
    await authenticateMock(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await captureSizes(page, 'landing-in', true);
  });

  test('login', async ({ page }) => {
    test.skip(!shouldRun('login'));
    await page.goto('/login');
    await expect(page.getByText('Welcome back')).toBeVisible();
    await captureSizes(page, 'login', true);
  });

  test('login-error', async ({ page }) => {
    test.skip(!shouldRun('login-error'));
    await jsonRoute(page, 'http://127.0.0.1:4999/api/auth/login', 401, {
      ok: false,
      message: 'Invalid email or password. Please check your credentials and try again.',
    });
    await page.goto('/login');
    await page.getByPlaceholder('you@example.com').fill('alex@example.com');
    await page.getByPlaceholder('Minimum 8 characters').fill('wrongpass123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await captureSizes(page, 'login-error', true);
  });

  test('register', async ({ page }) => {
    test.skip(!shouldRun('register'));
    await page.goto('/register');
    await expect(page.getByText('Create your identity')).toBeVisible();
    await captureSizes(page, 'register', true);
  });

  test('notfound', async ({ page }) => {
    test.skip(!shouldRun('notfound'));
    await page.goto('/nope');
    await expect(page.getByText('Page not found')).toBeVisible();
    await captureSizes(page, 'notfound', true);
  });

  test('explore', async ({ page }) => {
    test.skip(!shouldRun('explore'));
    await authenticateMock(page);
    await page.goto('/explore');
    await expect(page.getByText('Explore the Network')).toBeVisible();
    await expect(page.getByText('DSA - Graph Sprint').first()).toBeVisible();
    await captureSizes(page, 'explore', true);
  });

  test('explore-empty', async ({ page }) => {
    test.skip(!shouldRun('explore-empty'));
    await authenticateMock(page);
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 200, { ok: true, publicRooms: [], history: [] });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/topics/trending', 200, { ok: true, topics: [] });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms/knowledge-feed', 200, { ok: true, feed: [] });
    await page.goto('/explore');
    await expect(page.getByText(/No public rooms right now/i).first()).toBeVisible();
    await captureSizes(page, 'explore-empty', true);
  });

  test('explore-long', async ({ page }) => {
    test.skip(!shouldRun('explore-long'));
    await authenticateMock(page, { displayName: 'Nguyễn Thị Phương Thảo — Senior CS Learner' });
    const longUnbroken = 'DistributedSystemsConsensusRaftPaxosAlgorithmsAndDataStructuresStudySprint'.repeat(2) + '123456789012';
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 200, {
      ...fixtureLobby,
      publicRooms: [
        { ...fixturePublicRoom, id: 'r-vi', title: 'Cấu trúc dữ liệu và giải thuật nâng cao' },
        { ...fixturePublicRoom, id: 'r-long', title: longUnbroken },
      ],
    });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/topics/trending', 200, {
      ok: true,
      topics: [
        { ...fixtureTrendingTopics.topics[0], id: 't-vi', name: 'Cấu trúc dữ liệu và giải thuật nâng cao' },
        ...fixtureTrendingTopics.topics,
      ],
    });
    await page.goto('/explore');
    await expect(page.getByText('Cấu trúc dữ liệu và giải thuật nâng cao').first()).toBeVisible();
    await captureSizes(page, 'explore-long', true);
  });

  test('explore-many', async ({ page }) => {
    test.skip(!shouldRun('explore-many'));
    await authenticateMock(page);
    const rooms = Array.from({ length: 30 }, (_, i) => ({
      ...fixturePublicRoom,
      id: `room-${i + 1}`,
      title: `Study Sprint #${i + 1} — Algorithms & Backend`,
      participantCount: (i % 5) + 1,
    }));
    const topics = Array.from({ length: 12 }, (_, i) => ({
      ...fixtureTrendingTopics.topics[i % 2],
      id: `topic-${i + 1}`,
      name: `Topic Cluster ${i + 1}`,
      category: i % 3 === 0 ? 'programming' : i % 3 === 1 ? 'engineering' : 'systems',
    }));
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 200, { ok: true, publicRooms: rooms, history: [] });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/topics/trending', 200, { ok: true, topics });
    await page.goto('/explore');
    await expect(page.getByText('Study Sprint #1 — Algorithms & Backend').first()).toBeVisible();
    await captureSizes(page, 'explore-many', true);
  });

  test('explore-nomatch', async ({ page }) => {
    test.skip(!shouldRun('explore-nomatch'));
    await authenticateMock(page);
    await page.goto('/explore?q=zzzznotfound');
    await expect(page.getByText(/No rooms found for/i)).toBeVisible();
    await captureSizes(page, 'explore-nomatch', true);
  });

  test('explore-loading', async ({ page }) => {
    test.skip(!shouldRun('explore-loading'));
    await authenticateMock(page);
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    await page.route('http://127.0.0.1:4999/api/rooms', async (route) => {
      await gate;
      await route.abort();
    });
    await page.goto('/explore');
    await expect(page.locator('svg.animate-spin')).toBeVisible();
    await captureSizes(page, 'explore-loading', true);
    release();
  });

  test('explore-error', async ({ page }) => {
    test.skip(!shouldRun('explore-error'));
    await authenticateMock(page);
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 500, { ok: false, message: 'Server error' });
    await page.goto('/explore');
    await expect(page.getByText(/Failed to load explore data/i)).toBeVisible();
    await captureSizes(page, 'explore-error', true);
  });

  test('dashboard', async ({ page }) => {
    test.skip(!shouldRun('dashboard'));
    await authenticateMock(page);
    await page.goto('/dashboard');
    await expect(page.getByText('Weekly Wrap')).toBeVisible();
    await expect(page.getByText('Study Velocity')).toBeVisible();
    await captureSizes(page, 'dashboard', true);
  });

  test('dashboard-new', async ({ page }) => {
    test.skip(!shouldRun('dashboard-new'));
    await authenticateMock(page);
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/metrics', 200, {
      ok: true,
      weeklyMinutes: [],
      totalMinutes: 0,
      focusMinutes: 0,
      roomsJoined: 0,
      currentStreak: 0,
    });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/skill-tree', 200, { ok: true, skills: [] });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/last-session', 200, { ok: true, room: null });
    await page.goto('/dashboard');
    await expect(page.getByText('Weekly Wrap')).toBeVisible();
    await captureSizes(page, 'dashboard-new', true);
  });

  test('dashboard-long', async ({ page }) => {
    test.skip(!shouldRun('dashboard-long'));
    await authenticateMock(page);
    const skills = Array.from({ length: 12 }, (_, i) => ({
      ...fixtureSkillTree.skills[i % 2],
      name:
        i === 0
          ? 'DistributedConsensusAndFaultTolerantStorageSystemsArchitecture'
          : `Engineering Skill Track #${i + 1}`,
      slug: `skill-${i + 1}`,
      proficiencyScore: 20 + ((i * 7) % 75),
    }));
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/skill-tree', 200, { ok: true, skills });
    await page.goto('/dashboard');
    await expect(page.getByText('DistributedConsensusAndFaultTolerantStorageSystemsArchitecture')).toBeVisible();
    await captureSizes(page, 'dashboard-long', true);
  });

  test('dashboard-error', async ({ page }) => {
    test.skip(!shouldRun('dashboard-error'));
    await authenticateMock(page);
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/metrics', 500, { ok: false, message: 'Failed' });
    await page.goto('/dashboard');
    await expect(page.getByText(/Weekly Wrap/i)).toBeVisible();
    await captureSizes(page, 'dashboard-error', true);
  });

  test('profile', async ({ page }) => {
    test.skip(!shouldRun('profile'));
    await authenticateMock(page);
    await page.goto('/profile');
    await expect(page.getByRole('button', { name: /Edit Neural Profile/i })).toBeVisible();
    await captureSizes(page, 'profile', true);
  });

  test('profile-new', async ({ page }) => {
    test.skip(!shouldRun('profile-new'));
    await authenticateMock(page, { level: 1, headline: '' });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/profile', 200, {
      ...fixtureUserProfile,
      user: { ...fixtureUserProfile.user, level: 1, headline: '', bio: '', reputationScore: '0.00' },
      stats: { roomsJoined: 0, messagesSent: 0, achievementCount: 0 },
      achievements: [],
    });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/skill-tree', 200, { ok: true, skills: [] });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/achievements', 200, { ok: true, achievements: [] });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/feed', 200, { ok: true, feed: [] });
    await page.goto('/profile');
    await expect(page.getByRole('button', { name: /Edit Neural Profile/i })).toBeVisible();
    await captureSizes(page, 'profile-new', true);
  });

  test('profile-long', async ({ page }) => {
    test.skip(!shouldRun('profile-long'));
    const longName = 'Nguyễn Thị Phương Thảo — CS Graduate Lead';
    const longHeadline =
      'Researching distributed consensus protocols, database storage engines, and real-time collaborative learning tools for IT students.';
    await authenticateMock(page, { displayName: longName, headline: longHeadline });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/profile', 200, {
      ...fixtureUserProfile,
      user: { ...fixtureUserProfile.user, displayName: longName, headline: longHeadline },
    });
    await page.goto('/profile');
    await expect(page.getByText(longName).first()).toBeVisible();
    await captureSizes(page, 'profile-long', true);
  });

  test('profile-many', async ({ page }) => {
    test.skip(!shouldRun('profile-many'));
    await authenticateMock(page);
    const rarities = ['common', 'rare', 'epic', 'legendary'] as const;
    const achievements = Array.from({ length: 24 }, (_, i) => ({
      ...fixtureUserAchievements.achievements[0],
      code: `ACH_${i + 1}`,
      name: `Milestone Badge #${i + 1}`,
      rarity: rarities[i % rarities.length],
    }));
    const feed = Array.from({ length: 30 }, (_, i) => ({
      ...fixtureUserFeed.feed[0],
      id: `act-${i + 1}`,
      summary: `Completed focused session #${i + 1} in Graph Sprint`,
    }));
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/achievements', 200, { ok: true, achievements });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/feed', 200, { ok: true, feed });
    await page.goto('/profile');
    await expect(page.getByText('Milestone Badge #1', { exact: true })).toBeVisible();
    await captureSizes(page, 'profile-many', true);
  });

  test('edit', async ({ page }) => {
    test.skip(!shouldRun('edit'));
    await authenticateMock(page);
    await page.goto('/profile');
    await page.getByRole('button', { name: /Edit Neural Profile/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await captureSizes(page, 'edit', false);
  });

  test('edit-error', async ({ page }) => {
    test.skip(!shouldRun('edit-error'));
    await authenticateMock(page);
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/profile', 400, {
      ok: false,
      message: 'Could not save profile changes. Display name is required.',
    });
    // Allow initial GET /api/users/profile to succeed and fail only PUT
    await page.unroute('http://127.0.0.1:4999/api/users/profile');
    await page.route('http://127.0.0.1:4999/api/users/profile', (route) => {
      if (route.request().method().toUpperCase() === 'PUT') {
        return route.fulfill({
          status: 400,
          contentType: 'application/json',
          headers: CORS_HEADERS,
          body: JSON.stringify({ ok: false, message: 'Could not save profile changes.' }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS_HEADERS,
        body: JSON.stringify(fixtureUserProfile),
      });
    });
    await page.goto('/profile');
    await page.getByRole('button', { name: /Edit Neural Profile/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /Save Changes/i }).click();
    await expect(page.getByText(/Could not save profile changes/i)).toBeVisible();
    await captureSizes(page, 'edit-error', false);
  });

  test('toast', async ({ page }) => {
    test.skip(!shouldRun('toast'));
    await authenticateMock(page);
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms/room-1/join', 200, {
      ...fixtureJoinResponse,
      unlockedAchievement: {
        code: 'FIRST_ROOM',
        name: 'First Room',
        description: 'Joined your first study room.',
        rarity: 'common',
      },
    });
    await page.goto('/rooms');
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByText('Achievement unlocked')).toBeVisible();
    await captureSizes(page, 'toast', false);
  });

  test('rooms', async ({ page }) => {
    test.skip(!shouldRun('rooms'));
    await authenticateMock(page);
    await page.goto('/rooms');
    await expect(page.getByText('Create a new room')).toBeVisible();
    await captureSizes(page, 'rooms', true);
  });

  test('room', async ({ page }) => {
    test.skip(!shouldRun('room'));
    await authenticateMock(page);
    await page.goto('/rooms');
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByText('Maya Chen').first()).toBeVisible();
    await captureSizes(page, 'room', false);
  });

  test('room-chat', async ({ page }) => {
    test.skip(!shouldRun('room-chat'));
    await authenticateMock(page);
    await page.goto('/rooms');
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByText('Maya Chen').first()).toBeVisible();
    const chatInput = page.getByPlaceholder('Send a message...');
    await chatInput.fill('Let us review Dijkstra complexity after this sprint.');
    await chatInput.press('Enter');
    await expect(page.getByText('Let us review Dijkstra complexity after this sprint.')).toBeVisible();
    await captureSizes(page, 'room-chat', false, async (width) => {
      if (width === 375) {
        const chatTab = page.getByRole('button', { name: /^Chat$/i });
        if (await chatTab.isVisible()) {
          await chatTab.click();
        }
      }
    });
  });
});

// Keep fixtureKnowledgeFeed referenced
void fixtureKnowledgeFeed;
