import { E2E_ORIGIN } from './origin';
import type { Page, Route } from '@playwright/test';
import type { AdminAction, AdminReport, AdminUser, Room } from '@nexus/contracts';
import { action, adminPerson, adminRoom, adminSessionUser, adminUser, person, report } from '../../tests/helpers/admin';
import { fixturePreview } from '../../tests/helpers/fixtures';

export const API = 'http://127.0.0.1:4999';
const HEADERS = {
  'access-control-allow-origin': E2E_ORIGIN,
  'access-control-allow-credentials': 'true',
};

export const reply = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', headers: HEADERS, body: JSON.stringify(body) });

/** 500 characters without a space: the worst case for wrapping. */
export const LONG = 'x'.repeat(500);

const reports = (): AdminReport[] => [
  report({ group: { id: 'group-1', name: 'Night owls' } }),
  report({ id: 'report-2', targetType: 'question', content: LONG, reason: LONG, isAnonymous: true, reportedUser: null }),
  report({
    id: 'report-3',
    targetType: 'user',
    content: null,
    contentState: null,
    reportedUser: person(3, { displayName: 'AlexandriaBartholomewChristophersmithson' }),
    room: { id: 'room-9', slug: 'long-one', title: LONG.slice(0, 80), visibility: 'public', status: 'archived' },
  }),
];

const users = (): AdminUser[] => [
  adminUser(1, { person: adminPerson, role: 'admin' }),
  adminUser(2),
  adminUser(3, {
    person: person(3, { displayName: 'AlexandriaBartholomewChristophersmithson', username: 'x'.repeat(30) }),
    suspension: { until: '2027-01-02T12:00:00.000Z' },
  }),
  adminUser(4, { role: 'admin' }),
];

const rooms = (): Room[] => [
  adminRoom({ participantCount: 3 }),
  adminRoom({ id: 'room-2', slug: 'long-one', title: LONG.slice(0, 100), visibility: 'public', participantCount: 1 }),
];

const actions = (): AdminAction[] => [
  action({ id: 'a1', action: 'room.enter', reason: 'A report says the room is used for spam' }),
  action({ id: 'a2', action: 'user.suspend', targetType: 'user', targetUser: person(2), reason: LONG, expiresAt: '2027-01-02T12:00:00.000Z' }),
  action({ id: 'a3', action: 'content.hide', targetType: 'question', actor: null }),
];

export interface AdminApiOptions {
  empty?: boolean;
  failed?: boolean;
}

/** Signs an admin in and answers the admin endpoints. Call after `installMockApi`. */
export async function installAdminApi(page: Page, { empty = false, failed = false }: AdminApiOptions = {}) {
  let open = empty ? [] : reports();
  let entered = false;
  const sent: { method: string; path: string; body: unknown }[] = [];

  await page.route(`${API}/api/auth/{refresh,me}`, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fallback();
    return reply(route, 200, { ok: true, accessToken: 'e2e-access-token', user: adminSessionUser });
  });

  // A private room: refused until the admin's entry, then watching only.
  await page.route(`${API}/api/rooms/dsa-graph-sprint/preview`, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fallback();
    const refused = { allowed: false, code: 'INVITE_REQUIRED' as const };
    return reply(
      route,
      200,
      entered
        ? fixturePreview({ join: refused, preview: { visibility: 'private' } })
        : fixturePreview({ join: refused, silent: refused, preview: null }),
    );
  });

  await page.route(`${API}/api/admin/**`, (route) => {
    const request = route.request();
    const method = request.method();
    if (method === 'OPTIONS') return route.fallback();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/admin', '');
    if (method !== 'GET') sent.push({ method, path, body: request.postDataJSON() });

    if (method === 'GET') {
      if (failed) return reply(route, 500, { ok: false, code: 'INTERNAL', message: 'Down.' });
      if (path === '/reports') {
        const status = url.searchParams.get('status');
        return reply(route, 200, { ok: true, reports: status === 'open' ? open : [], hasMore: false });
      }
      if (path === '/users') return reply(route, 200, { ok: true, users: empty ? [] : users() });
      if (path === '/rooms') return reply(route, 200, { ok: true, rooms: empty ? [] : rooms(), hasMore: false });
      return reply(route, 200, { ok: true, actions: empty ? [] : actions(), hasMore: false });
    }

    const [, reportId] = /^\/reports\/([^/]+)/.exec(path) ?? [];
    if (reportId && path.endsWith('/content')) {
      open = open.map((r) => (r.id === reportId ? { ...r, contentState: 'hidden' as const } : r));
    } else if (reportId) {
      open = open.filter((r) => r.id !== reportId);
    }
    if (path.endsWith('/entry')) {
      entered = true;
      return reply(route, 201, { ok: true, slug: 'dsa-graph-sprint', expiresAt: '2026-12-25T14:00:00.000Z' });
    }
    return reply(route, 200, { ok: true });
  });

  return { sent };
}
