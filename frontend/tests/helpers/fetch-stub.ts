import { profileDeskRoutes } from "./profile";
import { vi } from 'vitest';
import { fixtureOnboarding, fixturePreview, fixtureTopics } from './fixtures';

export interface RecordedFetchCall {
  method: string;
  path: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
  jsonBody: unknown;
}

export interface StubResponse {
  status?: number;
  body?: unknown;
  rawText?: string;
  headers?: Record<string, string>;
}

type RouteHandler = StubResponse | ((req: RecordedFetchCall) => StubResponse | Promise<StubResponse>);

function headersToObject(headers: HeadersInit | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!headers) return result;
  const h = new Headers(headers);
  h.forEach((value, key) => {
    result[key.toLowerCase()] = value;
  });
  return result;
}

// Every stub knows the preview of the fixture room and the topic list; a test's own route wins.
const defaultRoutes: Record<string, RouteHandler> = {
  ...profileDeskRoutes,
  'GET /api/rooms/dsa-graph-sprint/preview': () => ({ status: 200, body: fixturePreview() }),
  'GET /api/rooms/room-1/preview': () => ({ status: 200, body: fixturePreview() }),
  'GET /api/topics': { status: 200, body: fixtureTopics },
  'GET /api/users/onboarding': { status: 200, body: fixtureOnboarding },
  'GET /api/notifications': {
    status: 200,
    body: { ok: true, notifications: [], hasMore: false, unread: 0 },
  },
  'GET /api/notifications?*': {
    status: 200,
    body: { ok: true, notifications: [], hasMore: false, unread: 0 },
  },
  'POST /api/notifications/read': {
    status: 200,
    body: { ok: true, unread: 0 },
  },
  'GET /api/notifications/settings': {
    status: 200,
    body: {
      ok: true,
      settings: {
        mention: true,
        question_answered: true,
        answer_accepted: true,
        group_session_started: true,
        group_invited: true,
        note_public_asked: true,
        board_question_answered: true,
      },
    },
  },
  'PUT /api/notifications/settings': (req) => ({
    status: 200,
    body: {
      ok: true,
      settings: {
        mention: true,
        question_answered: true,
        answer_accepted: true,
        group_session_started: true,
        group_invited: true,
        note_public_asked: true,
        board_question_answered: true,
        ...(typeof req.jsonBody === 'object' && req.jsonBody !== null
          ? (req.jsonBody as Record<string, boolean>)
          : {}),
      },
    },
  }),
  'GET /api/notes': { status: 200, body: { ok: true, notes: [], hasMore: false } },
  'GET /api/notes?*': { status: 200, body: { ok: true, notes: [], hasMore: false } },
  'GET /api/notes/about-me': { status: 200, body: { ok: true, notes: [] } },
  'GET /api/notes/public': { status: 200, body: { ok: true, notes: [], hasMore: false } },
  'GET /api/notes/public?*': { status: 200, body: { ok: true, notes: [], hasMore: false } },
};

export function installFetchStub(routes: Record<string, RouteHandler> = {}) {
  const routeMap = new Map<string, RouteHandler[]>();
  const calls: RecordedFetchCall[] = [];

  for (const [key, handler] of Object.entries({ ...defaultRoutes, ...routes })) {
    routeMap.set(key.toUpperCase(), [handler]);
  }

  function routeKey(method: string, path: string) {
    return `${method.toUpperCase()} ${path}`;
  }

  function setRoute(method: string, path: string, ...handlers: RouteHandler[]) {
    routeMap.set(routeKey(method, path), handlers);
  }

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(urlStr, 'http://localhost:4000');
    const method = (init?.method || 'GET').toUpperCase();
    const path = url.pathname + url.search;
    const body = typeof init?.body === 'string' ? init.body : null;
    let jsonBody: unknown = null;
    if (body) {
      try {
        jsonBody = JSON.parse(body);
      } catch {
        jsonBody = null;
      }
    }

    const recorded: RecordedFetchCall = {
      method,
      path,
      url: urlStr,
      headers: headersToObject(init?.headers),
      body,
      jsonBody,
    };
    calls.push(recorded);

    const key = routeKey(method, path);
    const roomsBaseKey = routeKey('GET', '/api/rooms');
    const defaultRoomsFallback =
      method === 'GET' && path === '/api/rooms?sort=for_you'
        ? routeMap.get(roomsBaseKey) || routeMap.get(roomsBaseKey.toUpperCase())
        : undefined;
    // 'GET /path?*' answers any query string that has no route of its own.
    const anyKey = `${routeKey(method, url.pathname)}?*`;
    const anyQuery = url.search
      ? routeMap.get(anyKey) || routeMap.get(anyKey.toUpperCase())
      : undefined;
    const queue =
      routeMap.get(key) || routeMap.get(key.toUpperCase()) || defaultRoomsFallback || anyQuery;
    if (!queue || queue.length === 0) {
      throw new Error(`Unexpected fetch request: ${method} ${path}`);
    }

    const handler = queue.length > 1 ? queue.shift()! : queue[0];
    const res = typeof handler === 'function' ? await handler(recorded) : handler;
    const status = res.status ?? 200;
    const textValue = res.rawText !== undefined ? res.rawText : res.body !== undefined ? JSON.stringify(res.body) : '';

    return {
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers({ 'content-type': 'application/json', ...res.headers }),
      text: async () => textValue,
      json: async () => (textValue ? JSON.parse(textValue) : {}),
    } as unknown as Response;
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  return {
    calls,
    fetchMock,
    setRoute,
    restore() {
      globalThis.fetch = originalFetch;
    },
  };
}
