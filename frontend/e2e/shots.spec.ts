import { E2E_ORIGIN } from './helpers/origin';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  fixtureHistoryRoom,
  fixtureJoinResponse,
  fixtureKnowledgeFeed,
  fixtureLastSession,
  fixtureLobby,
  fixtureOtherUser,
  fixtureParticipant,
  fixturePublicRoom,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureSkillTree,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserProfile,
} from '../tests/helpers/fixtures';
import { PREVIEW_MARKER, joinFromLobby } from './helpers/entry';
import { emptyBoardState, filledBoardState, installBoardMock, longBoardState } from './helpers/board';
import { installAdminApi } from './helpers/admin';
import { installFakeSocketIo } from './helpers/fake-socket-io';
import { installMockApi } from './helpers/mock-api';
import {
  emptySocialState,
  filledSocialState,
  installSocialMock,
  longSocialState,
} from './helpers/social';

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
  'access-control-allow-origin': E2E_ORIGIN,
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
  sizes: readonly { width: number; height: number }[] = SIZES,
) {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  for (const size of sizes) {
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
    await page.getByLabel('Password').fill('wrongpass123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await captureSizes(page, 'login-error', true);
  });

  test('register', async ({ page }) => {
    test.skip(!shouldRun('register'));
    await page.goto('/register');
    await expect(page.getByText('Create your account')).toBeVisible();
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
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms*', 200, { ok: true, publicRooms: [], history: [] });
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
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms*', 200, {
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
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms*', 200, { ok: true, publicRooms: rooms, history: [] });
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
    await page.route('http://127.0.0.1:4999/api/rooms*', async (route) => {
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
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms*', 500, { ok: false, message: 'Server error' });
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
    const socket = await installFakeSocketIo(page);
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByText('Live Chat')).toBeVisible();
    socket.sendAchievement({
      code: 'FIRST_ROOM',
      name: 'First Room',
      description: 'Joined your first study room.',
      rarity: 'common',
    });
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
    await joinFromLobby(page);
    await expect(page.getByText('Maya Chen').first()).toBeVisible();
    await captureSizes(page, 'room', false);
  });

  test('room-chat', async ({ page }) => {
    test.skip(!shouldRun('room-chat'));
    await authenticateMock(page);
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByText('Maya Chen').first()).toBeVisible();
    const chatInput = page.getByPlaceholder('Send a message...');
    await chatInput.fill('Let us review Dijkstra complexity after this sprint.');
    await chatInput.press('Enter');
    await expect(page.getByText('Let us review Dijkstra complexity after this sprint.')).toBeVisible();
    await captureSizes(page, 'room-chat', false, async (width) => {
      if (width < 1024) {
        const chatTab = page.getByRole('button', { name: /^Chat$/i });
        if (await chatTab.isVisible()) {
          await chatTab.click();
        }
      }
    });
  });

  async function installShotSocket(
    page: Page,
    opts: {
      participants?: Array<typeof fixtureParticipant>;
      phase?: 'PROBLEM' | 'DISCUSSION' | 'SOLUTION';
      pomodoroState?: {
        roomId: string;
        cycleType: 'focus' | 'short_break' | 'long_break';
        status: 'running' | 'paused';
        endsAt: number | null;
        remainingMs: number | null;
      } | null;
      isLurker?: boolean;
    } = {},
  ) {
    await page.routeWebSocket(/socket\.io/, (ws) => {
      ws.send(
        '0{"sid":"e2e-sid-1","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
      );
      ws.onMessage((raw) => {
        const msg = typeof raw === 'string' ? raw : raw.toString('utf8');
        if (msg === '2') {
          ws.send('3');
          return;
        }
        if (msg.startsWith('40')) {
          ws.send('40{"sid":"e2e-ns-1"}');
          return;
        }
        const match = /^42(\d*)(\[[\s\S]*\])$/.exec(msg);
        if (!match) return;
        const [, ackId, jsonStr] = match;
        let parsed: unknown;
        try {
          parsed = JSON.parse(jsonStr);
        } catch {
          return;
        }
        if (!Array.isArray(parsed) || typeof parsed[0] !== 'string') return;
        const [event, payload] = parsed as [string, Record<string, unknown>];
        if (event === 'room:join') {
          const isLurker = opts.isLurker ?? Boolean(payload.lurk);
          const rawOthers = opts.participants
            ? opts.participants.map((p) => ({ role: 'member' as const, connected: true, ...p }))
            : fixtureSnapshot.participants.filter((p) => p.userId !== fixtureUser.id);
          const participants = isLurker ? rawOthers : [{ ...fixtureSelfLiveParticipant, socketId: 'e2e-ns-1' }, ...rawOthers];
          const snapshot = {
            ...fixtureSnapshot,
            participants,
            phase: opts.phase ?? fixtureSnapshot.phase,
            timer: opts.pomodoroState ?? null,
            isLurker,
            serverTime: Date.now(),
          };
          if (ackId) {
            ws.send(`43${ackId}${JSON.stringify([{ ok: true, data: snapshot }])}`);
          }
          return;
        }
        if (ackId) {
          ws.send(`43${ackId}${JSON.stringify([{ ok: true }])}`);
        }
      });
    });
  }

  function makeShotParticipants(count: number) {
    const statuses = ['coding', 'reading', 'stuck'] as const;
    return Array.from({ length: count }, (_, i) => ({
      ...fixtureParticipant,
      socketId: `sock-shot-${i + 1}`,
      userId: `user-shot-${i + 1}`,
      username: `learner${i + 1}`,
      displayName: i === 0 ? 'Maya Chen' : `Learner ${i + 1}`,
      headline: `CS Track #${i + 1}`,
      isMicOn: i % 2 === 0,
      isCameraOn: false,
      status: statuses[i % statuses.length],
    }));
  }

  async function selectPaneUnder1024(page: Page, width: number, pane: 'People' | 'Video' | 'Chat') {
    if (width < 1024) {
      const tab = page.getByRole('button', { name: new RegExp(`^${pane}$`, 'i') });
      if (await tab.isVisible()) {
        await tab.click();
      }
    }
  }

  test('rooms-new', async ({ page }) => {
    test.skip(!shouldRun('rooms-new'));
    await authenticateMock(page);
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 200, {
      ok: true,
      publicRooms: [],
      history: [],
    });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/last-session', 200, {
      ok: true,
      room: null,
    });
    await page.goto('/rooms');
    await expect(page.getByText('Create a new room')).toBeVisible();
    await captureSizes(page, 'rooms-new', true);
  });

  test('rooms-long', async ({ page }) => {
    test.skip(!shouldRun('rooms-long'));
    await authenticateMock(page);
    const longTitle = 'DistributedConsensusRaftPaxosStudySprintAlgorithms'.repeat(3) + '1234567890';
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 200, {
      ok: true,
      publicRooms: [{ ...fixturePublicRoom, title: longTitle }],
      history: [{ ...fixtureHistoryRoom, title: longTitle }],
    });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/users/last-session', 200, {
      ok: true,
      room: { ...fixtureLastSession.room, title: longTitle },
    });
    await page.goto('/rooms');
    await expect(page.getByText('Create a new room')).toBeVisible();
    await captureSizes(page, 'rooms-long', true);
  });

  test('rooms-many', async ({ page }) => {
    test.skip(!shouldRun('rooms-many'));
    await authenticateMock(page);
    const publicRooms = Array.from({ length: 30 }, (_, i) => ({
      ...fixturePublicRoom,
      id: `pub-${i + 1}`,
      title: `Public Study Room #${i + 1}`,
    }));
    const history = Array.from({ length: 10 }, (_, i) => ({
      ...fixtureHistoryRoom,
      id: `hist-${i + 1}`,
      title: `Past Study Room #${i + 1}`,
      status: i % 3 === 0 ? 'closed' : 'active',
    }));
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 200, {
      ok: true,
      publicRooms,
      history,
    });
    await page.goto('/rooms');
    await expect(page.getByText('Public Study Room #1', { exact: true })).toBeVisible();
    await captureSizes(page, 'rooms-many', true);
  });

  test('rooms-error', async ({ page }) => {
    test.skip(!shouldRun('rooms-error'));
    await authenticateMock(page);
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms', 500, {
      ok: false,
      message: 'Failed to load study rooms.',
    });
    await page.goto('/rooms');
    await expect(page.getByText('Create a new room')).toBeVisible();
    await page.getByRole('button', { name: /Create room and enter/i }).click();
    await expect(page.getByText(/Please add a room title/i)).toBeVisible();
    await captureSizes(page, 'rooms-error', true);
  });

  test('join', async ({ page }) => {
    test.skip(!shouldRun('join'));
    await authenticateMock(page);
    await page.goto('/rooms/room-1');
    await expect(page.getByText(PREVIEW_MARKER)).toBeVisible();
    await captureSizes(page, 'join', true);
  });

  test('join-error', async ({ page }) => {
    test.skip(!shouldRun('join-error'));
    await authenticateMock(page);
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms/room-1/join', 500, {
      ok: false,
      message: 'Room is currently full.',
    });
    await page.goto('/rooms/room-1');
    await page.getByRole('button', { name: /^Join room$/i }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await captureSizes(page, 'join-error', true);
  });

  test('room-alone', async ({ page }) => {
    test.skip(!shouldRun('room-alone'));
    await authenticateMock(page);
    await installShotSocket(page, { participants: [], phase: 'DISCUSSION' });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByText('Waiting for others to join')).toBeVisible();
    await captureSizes(page, 'room-alone', false, (w) => selectPaneUnder1024(page, w, 'Video'));
  });

  test('room-2', async ({ page }) => {
    test.skip(!shouldRun('room-2'));
    await authenticateMock(page);
    await installShotSocket(page, { participants: makeShotParticipants(1), phase: 'DISCUSSION' });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByText('Maya Chen').first()).toBeVisible();
    await captureSizes(page, 'room-2', false, (w) => selectPaneUnder1024(page, w, 'Video'));
  });

  test('room-5', async ({ page }) => {
    test.skip(!shouldRun('room-5'));
    await authenticateMock(page);
    await installShotSocket(page, { participants: makeShotParticipants(4), phase: 'DISCUSSION' });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByText('Learner 4').first()).toBeVisible();
    await captureSizes(page, 'room-5', false, (w) => selectPaneUnder1024(page, w, 'Video'));
  });

  test('room-9', async ({ page }) => {
    test.skip(!shouldRun('room-9'));
    await authenticateMock(page);
    await installShotSocket(page, { participants: makeShotParticipants(8), phase: 'DISCUSSION' });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByText('Learner 8').first()).toBeVisible();
    await captureSizes(page, 'room-9', false, (w) => selectPaneUnder1024(page, w, 'Video'));
  });

  test('room-viewer', async ({ page }) => {
    test.skip(!shouldRun('room-viewer'));
    await authenticateMock(page);
    await installShotSocket(page, {
      participants: makeShotParticipants(2),
      phase: 'DISCUSSION',
      isLurker: true,
    });
    await page.goto('/rooms');
    await joinFromLobby(page, { silent: true });
    await expect(page.getByText('Watching', { exact: true })).toBeVisible();
    await captureSizes(page, 'room-viewer', false, (w) => selectPaneUnder1024(page, w, 'Video'));
  });

  test('room-guest', async ({ page }) => {
    test.skip(!shouldRun('room-guest'));
    await authenticateMock(page, fixtureOtherUser);
    await installShotSocket(page, { participants: makeShotParticipants(1), phase: 'DISCUSSION' });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
    await captureSizes(page, 'room-guest', false, (w) => selectPaneUnder1024(page, w, 'Video'));
  });

  test('room-problem', async ({ page }) => {
    test.skip(!shouldRun('room-problem'));
    await authenticateMock(page);
    await installShotSocket(page, { participants: makeShotParticipants(1), phase: 'PROBLEM' });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByText('Chat opens in the next phase or in a break.').first()).toBeVisible();
    await captureSizes(page, 'room-problem', false, (w) => selectPaneUnder1024(page, w, 'Chat'));
  });

  test('room-solution', async ({ page }) => {
    test.skip(!shouldRun('room-solution'));
    await authenticateMock(page);
    await installShotSocket(page, { participants: makeShotParticipants(1), phase: 'SOLUTION' });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByText(/Submit your answers and vote on approaches/i)).toBeVisible();
    await captureSizes(page, 'room-solution', false, (w) => selectPaneUnder1024(page, w, 'Video'));
  });

  test('room-timer', async ({ page }) => {
    test.skip(!shouldRun('room-timer'));
    await authenticateMock(page);
    await installShotSocket(page, {
      participants: makeShotParticipants(1),
      phase: 'DISCUSSION',
      pomodoroState: {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + 24 * 60 * 1000,
        remainingMs: null,
      },
    });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.locator('.font-mono').first()).toBeVisible();
    await captureSizes(page, 'room-timer', false, (w) => selectPaneUnder1024(page, w, 'Video'));
  });

  test('room-paused', async ({ page }) => {
    test.skip(!shouldRun('room-paused'));
    await authenticateMock(page);
    await installShotSocket(page, {
      participants: makeShotParticipants(1),
      phase: 'DISCUSSION',
      pomodoroState: {
        roomId: 'room-1',
        cycleType: 'short_break',
        status: 'paused',
        endsAt: null,
        remainingMs: 4 * 60 * 1000,
      },
    });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.locator('.font-mono').first()).toBeVisible();
    await captureSizes(page, 'room-paused', false, (w) => selectPaneUnder1024(page, w, 'Video'));
  });

  test('room-menu', async ({ page }) => {
    test.skip(!shouldRun('room-menu'));
    await authenticateMock(page);
    await installShotSocket(page, { participants: makeShotParticipants(1), phase: 'DISCUSSION' });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByTitle('Start Pomodoro')).toBeVisible();
    await captureSizes(page, 'room-menu', false, async (w) => {
      const menu = page.getByRole('menu');
      if (await menu.isVisible()) {
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
      }
      await selectPaneUnder1024(page, w, 'Video');
      await page.getByTitle('Start Pomodoro').click();
      await expect(menu).toBeVisible();
    });
  });

  test('chat-empty', async ({ page }) => {
    test.skip(!shouldRun('chat-empty'));
    await authenticateMock(page);
    await installShotSocket(page, { participants: makeShotParticipants(1), phase: 'DISCUSSION' });
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms/room-1/join', 200, {
      ...fixtureJoinResponse,
      messages: [],
    });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
    await captureSizes(page, 'chat-empty', false, (w) => selectPaneUnder1024(page, w, 'Chat'));
  });

  test('chat-long', async ({ page }) => {
    test.skip(!shouldRun('chat-long'));
    await authenticateMock(page);
    await installShotSocket(page, { participants: makeShotParticipants(1), phase: 'DISCUSSION' });
    const link200 = `https://docs.example.org/algorithms/graphs/${'shortest-path-benchmark-segment/'.repeat(5)}end`;
    const msg1000 = 'This is a long collaborative study explanation covering graph invariants, priority queues, and amortized analysis. '.repeat(
      9,
    );
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms/room-1/join', 200, {
      ...fixtureJoinResponse,
      messages: [
        {
          id: 'msg-link',
          body: link200,
          messageType: 'text',
          createdAt: '2026-12-20T10:05:00.000Z',
          senderUserId: fixtureOtherUser.id,
          senderName: fixtureOtherUser.displayName,
          senderAvatarUrl: fixtureOtherUser.avatarUrl,
        },
        {
          id: 'msg-long-own',
          body: msg1000,
          messageType: 'text',
          createdAt: '2026-12-20T10:06:00.000Z',
          senderUserId: fixtureUser.id,
          senderName: fixtureUser.displayName,
          senderAvatarUrl: fixtureUser.avatarUrl,
        },
        {
          id: 'msg-multiline',
          body: Array.from({ length: 10 }, (_, i) => `Line ${i + 1}: verify loop invariant`).join(
            '\n',
          ),
          messageType: 'text',
          createdAt: '2026-12-20T10:07:00.000Z',
          senderUserId: fixtureOtherUser.id,
          senderName: fixtureOtherUser.displayName,
          senderAvatarUrl: fixtureOtherUser.avatarUrl,
        },
      ],
    });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByRole('button', { name: /^Leave$/i })).toBeVisible();
    await captureSizes(page, 'chat-long', false, (w) => selectPaneUnder1024(page, w, 'Chat'));
  });

  test('chat-100', async ({ page }) => {
    test.skip(!shouldRun('chat-100'));
    await authenticateMock(page);
    await installShotSocket(page, { participants: makeShotParticipants(1), phase: 'DISCUSSION' });
    const messages = Array.from({ length: 100 }, (_, i) => ({
      id: `msg-100-${i + 1}`,
      body: `Message #${i + 1}: discussing shortest path relaxation step.`,
      messageType: 'text',
      createdAt: `2026-12-20T10:${String(i % 60).padStart(2, '0')}:00.000Z`,
      senderUserId: i % 2 === 0 ? fixtureOtherUser.id : fixtureUser.id,
      senderName: i % 2 === 0 ? fixtureOtherUser.displayName : fixtureUser.displayName,
      senderAvatarUrl: i % 2 === 0 ? fixtureOtherUser.avatarUrl : fixtureUser.avatarUrl,
    }));
    await jsonRoute(page, 'http://127.0.0.1:4999/api/rooms/room-1/join', 200, {
      ...fixtureJoinResponse,
      messages,
    });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByText('Message #100:')).toBeVisible();
    await captureSizes(page, 'chat-100', false, (w) => selectPaneUnder1024(page, w, 'Chat'));
  });

  test('people', async ({ page }) => {
    test.skip(!shouldRun('people'));
    await authenticateMock(page);
    const twelve = makeShotParticipants(11);
    twelve[0] = {
      ...twelve[0],
      displayName: 'AlexandriaBartholomewChristophersmithson',
    };
    await installShotSocket(page, { participants: twelve, phase: 'DISCUSSION' });
    await page.goto('/rooms');
    await joinFromLobby(page);
    await expect(page.getByText('Learner 11').first()).toBeVisible();
    await captureSizes(page, 'people', false, (w) => selectPaneUnder1024(page, w, 'People'));
  });

  const SOCIAL_SCREENS = [
    ['people-feed', '/people?tab=feed'],
    ['people-suggested', '/people?tab=suggested'],
    ['people-following', '/people?tab=following'],
    ['people-followers', '/people?tab=followers'],
    ['person', ''],
    ['settings-sharing', '/settings#sharing'],
  ] as const;
  const SOCIAL_STATES = [
    ['', filledSocialState],
    ['-empty', emptySocialState],
    ['-long', longSocialState],
  ] as const;

  for (const [screen, url] of SOCIAL_SCREENS) {
    for (const [suffix, makeState] of SOCIAL_STATES) {
      const name = `${screen}${suffix}`;
      test(name, async ({ page }) => {
        test.skip(!shouldRun(name));
        await authenticateMock(page);
        const state = makeState();
        await installSocialMock(page, state);
        await page.goto(url || `/people/${state.people[0].userId}`);
        await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
        await expect(page.getByRole('main').locator('[aria-hidden="true"].space-y-4')).toHaveCount(0);
        await captureSizes(page, name, true);
      });
    }
  }
});

test.describe('Screenshots of the study profile (Spec 054)', () => {
  test.skip(!SHOTS_DIR, 'Set SHOTS_DIR to capture screenshots');

  const states = [
    ['profile-desk', 'filled'], ['profile-desk-empty', 'empty'], ['profile-desk-long', 'long'],
    ['profile-desk-menu', 'filled'], ['share-dialog', 'filled'], ['share-made', 'filled'],
    ['share-page', 'filled'], ['share-page-empty', 'empty'], ['share-page-long', 'long'],
    ['share-gone', 'filled'], ['person-desk', 'filled'],
  ] as const;

  for (const [name, kind] of states) {
    test(name, async ({ page }) => {
      test.skip(!shouldRun(name));
      const { installStudyProfile, installVisitorProfile, PROFILE_SIZES, profileState, publicCode } = await import('./helpers/profile');
      const { socialMaya } = await import('../tests/helpers/social');
      const state = profileState(kind);
      await disableAnimations(page);
      if (name.startsWith('share-page') || name === 'share-gone') {
        await installVisitorProfile(page, state);
        await page.goto(`/share/${name === 'share-gone' ? 'gone' : publicCode}`);
        await expect(name === 'share-gone' ? page.getByText('This link does not work.') :
          page.getByRole('heading', { name: /on Nexus/ })).toBeVisible();
      } else {
        await installStudyProfile(page, state);
        if (name === 'person-desk') state.desk.desk.isVisible = true;
        await page.goto(name === 'person-desk' ? `/people/${socialMaya.userId}` : '/profile');
        await expect(page.getByRole('heading', { name: 'Desk', exact: true })).toBeVisible();
        if (name !== 'person-desk') await expect(page.getByRole('heading', { name: 'Share links' })).toBeVisible();
      }

      if (name === 'share-dialog' || name === 'share-made') {
        await page.getByRole('button', { name: 'New link' }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('checkbox', { name: 'My name' }).check();
        await dialog.getByRole('checkbox', { name: 'First Room' }).check();
        await dialog.getByRole('checkbox', { name: 'Study time' }).check();
        if (name === 'share-made') {
          await dialog.getByRole('button', { name: 'Make link' }).click();
          await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeVisible();
        }
      }

      const openMenu = name === 'profile-desk-menu' ? async () => {
        const button = page.getByRole('button', { name: /Place 3 of 6/ });
        if (await page.getByRole('menu').isVisible()) await page.keyboard.press('Escape');
        await button.click();
        await expect(page.getByRole('menu')).toBeVisible();
      } : undefined;
      const fullPage = name.startsWith('profile-desk') && name !== 'profile-desk-menu' || name === 'share-page-long';
      await captureSizes(page, name, fullPage, openMenu, PROFILE_SIZES);
    });
  }
});

test.describe('Screenshots of the admin pages (Spec 056)', () => {
  test.skip(!SHOTS_DIR, 'Set SHOTS_DIR to capture screenshots');
  const ADMIN_SIZES = [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 768, height: 1024 },
    { width: 375, height: 812 },
  ];
  const PAGES = [
    ['admin-reports', '/admin'],
    ['admin-people', '/admin/people?q=person'],
    ['admin-rooms', '/admin/rooms'],
    ['admin-log', '/admin/log'],
  ] as const;

  test.beforeEach(async ({ page }) => {
    await disableAnimations(page);
    await installMockApi(page);
    await installFakeSocketIo(page);
  });

  for (const [name, address] of PAGES) {
    for (const empty of [false, true]) {
      const shot = empty ? `${name}-empty` : name;
      test(shot, async ({ page }) => {
        test.skip(!shouldRun(shot));
        await installAdminApi(page, { empty });
        await page.goto(address);
        await expect(page.getByRole('heading', { level: 2 })).toBeVisible();
        await expect(empty ? page.getByText(/^(No|Nobody) /) : page.getByRole('listitem').first()).toBeVisible();
        await captureSizes(page, shot, true, undefined, ADMIN_SIZES);
      });
    }
  }

  test('admin-dialog', async ({ page }) => {
    test.skip(!shouldRun('admin-dialog'));
    await installAdminApi(page);
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Suspend person: Person 2' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await captureSizes(page, 'admin-dialog', false, undefined, ADMIN_SIZES);
  });

  test('admin-visit', async ({ page }) => {
    test.skip(!shouldRun('admin-visit'));
    await installAdminApi(page);
    await page.goto('/rooms/dsa-graph-sprint');
    await expect(page.getByRole('button', { name: 'Look into this room as an admin' })).toBeVisible();
    await captureSizes(page, 'admin-visit-preview', true, undefined, ADMIN_SIZES);
    await page.getByRole('button', { name: 'Look into this room as an admin' }).click();
    await page.getByRole('textbox', { name: 'Reason' }).fill('A report says this room is used for spam.');
    await page.getByRole('button', { name: 'Enter and log' }).click();
    await expect(page.getByText('Admin visit. This entry is logged with your reason.')).toBeVisible();
    await captureSizes(page, 'admin-visit', false, undefined, ADMIN_SIZES);
  });

  test('suspended', async ({ page }) => {
    test.skip(!shouldRun('suspended'));
    await jsonRoute(page, 'http://127.0.0.1:4999/api/auth/refresh', 403, {
      ok: false,
      code: 'SUSPENDED',
      message: 'This account is suspended.',
      until: '2027-01-02T12:00:00.000Z',
    });
    await page.goto('/explore');
    await expect(page.getByRole('heading', { name: 'This account is suspended' })).toBeVisible();
    await captureSizes(page, 'suspended', true, undefined, ADMIN_SIZES);
  });
});

test.describe('Screenshots of the question board (Spec 047)', () => {
  test.skip(!SHOTS_DIR, 'Set SHOTS_DIR to capture screenshots');
  const BOARD_SIZES = [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 375, height: 812 },
  ];

  test.beforeEach(async ({ page }) => {
    await disableAnimations(page);
    await installMockApi(page);
    await installFakeSocketIo(page);
    await page.route('http://127.0.0.1:4999/api/auth/refresh', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': E2E_ORIGIN,
          'access-control-allow-credentials': 'true',
        },
        body: JSON.stringify({ ok: true, accessToken: 'shots-token', user: fixtureUser }),
      }),
    );
  });

  const PAGES = [
    ['board', '/board'],
    ['board-question', '/board/11111111-1111-4111-8111-111111111111'],
    ['board-mine', '/board/mine'],
  ] as const;

  for (const [base, url] of PAGES) {
    for (const [suffix, makeState] of [
      ['', filledBoardState],
      ['-empty', emptyBoardState],
      ['-long', longBoardState],
    ] as const) {
      const name = `${base}${suffix}`;
      test(name, async ({ page }) => {
        test.skip(!shouldRun(name));
        const state = makeState();
        await installBoardMock(page, state);
        await page.goto(url);
        await expect(page.getByRole('main')).toBeVisible();
        await expect(page.getByText('Loading questions.')).toHaveCount(0);
        await expect(page.getByText('Loading question.')).toHaveCount(0);
        await captureSizes(page, name, true, undefined, BOARD_SIZES);
      });
    }
  }

  test('board-publish', async ({ page }) => {
    test.skip(!shouldRun('board-publish'));
    await installBoardMock(page, filledBoardState());
    await page.goto('/board/mine');
    await page.getByRole('button', { name: 'Put on the board' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await captureSizes(page, 'board-publish', false, undefined, BOARD_SIZES);
  });

  test('board-covered', async ({ page }) => {
    test.skip(!shouldRun('board-covered'));
    const state = filledBoardState();
    state.questions = [state.questions[2]];
    await installBoardMock(page, state);
    await page.goto('/board');
    await expect(page.getByText('Reported by several people.')).toBeVisible();
    await captureSizes(page, 'board-covered', true, undefined, BOARD_SIZES);
  });
});

// Keep fixtureKnowledgeFeed referenced
void fixtureKnowledgeFeed;
