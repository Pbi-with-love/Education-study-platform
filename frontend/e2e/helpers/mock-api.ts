import type { Page } from '@playwright/test';
import type { ChatMessage, RoomSnapshot } from '@nexus/contracts';
import {
  fixtureJoinResponse,
  fixtureKnowledgeFeed,
  fixtureLastSession,
  fixtureLobby,
  fixtureOnboarding,
  fixturePreview,
  fixtureTopics,
  fixtureSessionSummary,
  fixtureSkillTree,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../../tests/helpers/fixtures';

export interface MockApiOptions {
  getMessagesStore?: () => RoomSnapshot['messages'];
  initialJoinMessages?: ChatMessage[];
}

const AVATAR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#3b82f6"/><circle cx="32" cy="24" r="12" fill="#e0f2fe"/><rect x="16" y="40" width="32" height="18" rx="9" fill="#e0f2fe"/></svg>';

const BANNER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="#0f172a"/></svg>';

export async function installMockApi(page: Page, options: MockApiOptions = {}) {
  let loggedIn = false;
  let onboardingState = structuredClone(fixtureOnboarding.onboarding);

  // Deterministic external assets so screenshots never depend on network/CDN
  await page.route('https://api.dicebear.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: AVATAR_SVG }),
  );
  await page.route('https://images.unsplash.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: BANNER_SVG }),
  );

  await page.route('http://127.0.0.1:4999/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method().toUpperCase();
    const path = url.pathname;

    const json = (status: number, body: unknown) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': 'http://127.0.0.1:3100',
          'access-control-allow-credentials': 'true',
        },
        body: JSON.stringify(body),
      });

    if (method === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': 'http://127.0.0.1:3100',
          'access-control-allow-credentials': 'true',
          'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
          'access-control-allow-headers': 'Content-Type,Authorization',
        },
      });
    }

    if (method === 'POST' && path === '/api/auth/refresh') {
      if (!loggedIn) {
        return json(401, { ok: false, message: 'Refresh token is required.' });
      }
      return json(200, { ok: true, accessToken: 'e2e-access-token', user: fixtureUser });
    }

    if (method === 'POST' && path === '/api/auth/login') {
      loggedIn = true;
      return json(200, { ok: true, accessToken: 'e2e-access-token', user: fixtureUser });
    }

    if (method === 'POST' && path === '/api/auth/register') {
      loggedIn = true;
      onboardingState = { done: false, topics: [], level: null, goal: null, timeZone: null };
      return json(201, { ok: true, accessToken: 'e2e-access-token', user: fixtureUser });
    }

    if (method === 'GET' && path === '/api/users/onboarding') {
      return json(200, { ok: true, onboarding: onboardingState });
    }

    if (method === 'PUT' && path === '/api/users/onboarding') {
      const body = (req.postDataJSON() ?? {}) as {
        skip?: boolean;
        topicIds?: string[];
        level?: 'beginner' | 'intermediate' | 'advanced';
        goal?: string;
        timeZone?: string;
      };
      if (body.skip) {
        onboardingState = {
          ...onboardingState,
          done: true,
          timeZone: body.timeZone ?? onboardingState.timeZone,
        };
      } else {
        const chosen = (body.topicIds ?? [])
          .map((id) => fixtureTopics.topics.find((t) => t.id === id))
          .filter((t): t is NonNullable<typeof t> => Boolean(t))
          .map((t) => ({ id: t.id, slug: t.slug, name: t.name }));
        onboardingState = {
          done: true,
          topics: chosen,
          level: body.level ?? onboardingState.level,
          goal: body.goal ?? null,
          timeZone: body.timeZone ?? onboardingState.timeZone,
        };
      }
      return json(200, { ok: true, onboarding: onboardingState });
    }

    if (method === 'GET' && path === '/api/users/me/export') {
      return json(200, {
        identity: { username: fixtureUser.username, displayName: fixtureUser.displayName },
        rooms: [fixtureLobby.publicRooms[0]],
        sessions: [],
      });
    }

    if (method === 'DELETE' && path === '/api/users/me') {
      const body = (req.postDataJSON() ?? {}) as { password?: string };
      if (body.password !== 'password123') {
        return json(403, {
          ok: false,
          code: 'WRONG_PASSWORD',
          message: 'The password is not correct.',
        });
      }
      loggedIn = false;
      return json(200, { ok: true });
    }

    if (method === 'GET' && path === '/api/auth/me') {
      return json(200, { ok: true, user: fixtureUser });
    }

    if (method === 'POST' && path === '/api/auth/logout') {
      loggedIn = false;
      return json(200, { ok: true, message: 'Logged out successfully.' });
    }

    if (method === 'GET' && path === '/api/rooms') {
      return json(200, fixtureLobby);
    }

    if (method === 'GET' && /^\/api\/rooms\/[^/]+\/preview$/.test(path)) {
      return json(200, fixturePreview());
    }

    if (method === 'GET' && path === '/api/topics') {
      return json(200, fixtureTopics);
    }

    if (method === 'GET' && path === '/api/topics/trending') {
      return json(200, fixtureTrendingTopics);
    }

    if (method === 'GET' && path === '/api/rooms/knowledge-feed') {
      return json(200, fixtureKnowledgeFeed);
    }

    if (method === 'GET' && path === '/api/users/last-session') {
      return json(200, fixtureLastSession);
    }

    if (method === 'GET' && path === '/api/users/metrics') {
      return json(200, fixtureUserMetrics);
    }

    if (method === 'GET' && path === '/api/users/achievements') {
      return json(200, fixtureUserAchievements);
    }

    if (method === 'GET' && path === '/api/users/profile') {
      return json(200, fixtureUserProfile);
    }

    if (method === 'GET' && path === '/api/users/skill-tree') {
      return json(200, fixtureSkillTree);
    }

    if (method === 'GET' && path === '/api/users/feed') {
      return json(200, fixtureUserFeed);
    }

    if (method === 'POST' && path === '/api/rooms/room-1/join') {
      return json(200, {
        ...fixtureJoinResponse,
        messages: options.initialJoinMessages ?? fixtureJoinResponse.messages,
      });
    }

    if (method === 'GET' && /^\/api\/rooms\/[^/]+\/messages$/.test(path)) {
      const store = options.getMessagesStore ? options.getMessagesStore() : [];
      const before = url.searchParams.get('before');
      let endIdx = store.length;
      if (before) {
        const idx = store.findIndex((m) => m.id === before);
        if (idx < 0) {
          return json(404, { ok: false, code: 'MESSAGE_NOT_FOUND', message: 'Message not found.' });
        }
        endIdx = idx;
      }
      const startIdx = Math.max(0, endIdx - 50);
      return json(200, {
        ok: true,
        messages: store.slice(startIdx, endIdx),
        hasMore: startIdx > 0,
      });
    }

    if (method === 'POST' && path === '/api/rooms/room-1/leave') {
      return json(200, { ok: true, message: 'Left room successfully.' });
    }

    if (method === 'GET' && /^\/api\/sessions\/[^/]+\/summary$/.test(path)) {
      return json(200, fixtureSessionSummary);
    }

    return json(404, { ok: false, message: `Unmocked endpoint: ${method} ${path}` });
  });
}
