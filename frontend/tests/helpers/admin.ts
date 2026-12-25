import type { AdminAction, AdminReport, AdminUser, Person, Room } from '@nexus/contracts';
import { fixturePublicRoom, fixtureUser } from './fixtures';
import type { installAppStub } from './app';

export const adminSessionUser = { ...fixtureUser, role: 'admin' as const };

export const person = (n: number, overrides: Partial<Person> = {}): Person => ({
  userId: `user-${n}`,
  username: `person${n}`,
  displayName: `Person ${n}`,
  avatarUrl: null,
  ...overrides,
});

export const adminPerson: Person = {
  userId: fixtureUser.id,
  username: fixtureUser.username,
  displayName: fixtureUser.displayName,
  avatarUrl: null,
};

export const adminRoom = (overrides: Partial<Room> = {}): Room => ({
  ...fixturePublicRoom,
  visibility: 'private',
  ...overrides,
});

export const report = (overrides: Partial<AdminReport> = {}): AdminReport => ({
  id: 'report-1',
  status: 'open',
  targetType: 'message',
  targetId: 'message-1',
  reason: 'Spam',
  content: 'Buy my course now',
  contentState: 'visible',
  isAnonymous: false,
  reportedUser: person(2),
  room: { id: 'room-1', slug: 'dsa-graph-sprint', title: 'DSA - Graph Sprint', visibility: 'private', status: 'active' },
  group: null,
  createdAt: '2026-12-20T10:00:00.000Z',
  handledBy: null,
  handledAt: null,
  note: null,
  ...overrides,
});

export const adminUser = (n: number, overrides: Partial<AdminUser> = {}): AdminUser => ({
  person: person(n),
  role: 'user',
  createdAt: '2026-12-01T10:00:00.000Z',
  suspension: null,
  ...overrides,
});

export const action = (overrides: Partial<AdminAction> = {}): AdminAction => ({
  id: 'action-1',
  action: 'room.close',
  actor: adminPerson,
  targetType: 'room',
  targetId: '3f1c7a90-0000-0000-0000-000000000000',
  targetUser: null,
  reportId: null,
  reason: 'Broke the rules',
  createdAt: '2026-12-20T14:05:00.000Z',
  expiresAt: null,
  ...overrides,
});

/** An admin is signed in; every list is empty unless a test sets its route. */
export function installAdminRoutes(stub: ReturnType<typeof installAppStub>) {
  stub.setRoute('POST', '/api/auth/refresh', {
    status: 200,
    body: { ok: true, accessToken: 'tok-admin', user: adminSessionUser },
  });
  stub.setRoute('GET', '/api/auth/me', { status: 200, body: { ok: true, user: adminSessionUser } });
  stub.setRoute('GET', '/api/admin/reports?status=open', { status: 200, body: { ok: true, reports: [], hasMore: false } });
  stub.setRoute('GET', '/api/admin/users?role=admin', { status: 200, body: { ok: true, users: [] } });
  stub.setRoute('GET', '/api/admin/users?suspended=true', { status: 200, body: { ok: true, users: [] } });
  stub.setRoute('GET', '/api/admin/rooms?status=active&page=1', { status: 200, body: { ok: true, rooms: [], hasMore: false } });
  stub.setRoute('GET', '/api/admin/actions', { status: 200, body: { ok: true, actions: [], hasMore: false } });
}
