import { act } from '@testing-library/react';
import { expect } from 'vitest';
import type {
  Group,
  GroupLastSessionResponse,
  GroupWeek,
  GroupChallengeResponse,
  GroupRole,
  GroupStreakResponse,
  GroupSummary,
  GroupsResponse,
  Room,
} from '@nexus/contracts';
import { installAppStub, renderAt } from './app';
import { GROUP_ID, makeGroup, me } from './groups';

export interface GroupServer {
  group: Group;
  summaries: GroupSummary[];
  invitations: GroupsResponse['invitations'];
  room: Room | null;
  lastSession: GroupLastSessionResponse['lastSession'];
  week: GroupWeek;
  challenge: GroupChallengeResponse['challenge'];
  link: GroupChallengeResponse['link'];
  streak: GroupStreakResponse['streak'];
}

export function summaryOf(group: Group, role: GroupRole): GroupSummary {
  const { id, name, icon, color, members } = group;
  return { id, name, icon, color, memberCount: members.length, role };
}

export const ok = (extra: object = {}, status = 200) => ({ status, body: { ok: true, ...extra } });
export const refuse = (status: number, code: string) => ({
  status,
  body: { ok: false, code, message: 'Raw server text' },
});

/** The whole app, signed in, with a small group server whose state the test may change. */
export function installGroupsApp(initial: Partial<GroupServer> = {}) {
  const api = installAppStub();
  const group = initial.group ?? makeGroup('owner');
  const server: GroupServer = {
    group,
    summaries: [summaryOf(group, 'owner')],
    invitations: [],
    room: null,
    lastSession: null,
    week: { startsAt: '2026-12-21T00:00:00Z', endsAt: '2026-12-28T00:00:00Z', minutes: 0, goalMinutes: null, timeZone: group.timeZone },
    challenge: null,
    link: null,
    streak: { weeks: 0, thisWeek: false, timeZone: group.timeZone },
    ...initial,
  };
  const at = `/api/groups/${GROUP_ID}`;
  api.setRoute('GET', '/api/groups', () =>
    ok({ groups: server.summaries, invitations: server.invitations }),
  );
  api.setRoute('GET', at, () => ok({ group: server.group }));
  api.setRoute('GET', `${at}/room`, () => ok({ room: server.room }));
  api.setRoute('GET', `${at}/last-session`, () => ok({ lastSession: server.lastSession }));
  api.setRoute('GET', `${at}/week`, () => ok({ week: server.week }));
  api.setRoute('GET', `${at}/challenge`, () => ok({ challenge: server.challenge, link: server.link }));
  api.setRoute('GET', `${at}/streak`, () => ok({ streak: server.streak }));
  api.setRoute('GET', `${at}/messages`, () => ok({ messages: [], hasMore: false }));
  api.setRoute('GET', `${at}/reports`, () => ok({ reports: [] }));
  return { api, server };
}

export type GroupsApp = ReturnType<typeof installGroupsApp>;

export function calls(app: GroupsApp, method: string, path: string) {
  return app.api.calls.filter((c) => c.method === method && c.path === path);
}

export async function renderPath(path: string) {
  const view = renderAt(path);
  await act(async () => {});
  return view;
}

/** A response that waits until the test releases it. */
export function held<T>(value: T) {
  let release = () => {};
  const promise = new Promise<T>((resolve) => {
    release = () => resolve(value);
  });
  return { promise, release: async () => act(async () => release()) };
}

export function expectPath(path: string) {
  expect(window.location.pathname + window.location.search).toBe(path);
}

export { GROUP_ID, me };
