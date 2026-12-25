import type { GroupMessage, RoomReportsResponse } from '@nexus/contracts';
import { GROUP_ID, maya, me, sam } from './groups';
import { ok, type GroupsApp } from './groups-app';

export type GroupReport = RoomReportsResponse['reports'][number];

export function makeGroupMessage(overrides: Partial<GroupMessage> = {}): GroupMessage {
  return {
    id: 'gmsg-1',
    groupId: GROUP_ID,
    body: 'Hello group!',
    createdAt: '2026-12-24T10:00:00.000Z',
    senderUserId: maya.userId,
    senderName: maya.displayName,
    senderAvatarUrl: maya.avatarUrl,
    mentions: [],
    ...overrides,
  };
}

export function makeGroupReport(overrides: Partial<GroupReport> = {}): GroupReport {
  return {
    id: 'rep-1',
    targetType: 'message',
    targetId: 'gmsg-1',
    reason: 'Spam',
    content: 'Buy my course',
    isAnonymous: false,
    reportedUser: sam,
    createdAt: '2026-12-24T10:05:00.000Z',
    ...overrides,
  };
}

export function installGroupChatRoutes(
  app: GroupsApp,
  initial: {
    messages?: GroupMessage[];
    hasMore?: boolean;
    reports?: GroupReport[];
  } = {},
) {
  const state = {
    messages: [...(initial.messages ?? [])],
    hasMore: initial.hasMore ?? false,
    reports: [...(initial.reports ?? [])],
    deletedIds: new Set<string>(),
    nextId: 100,
    byClientId: new Map<string, GroupMessage>(),
  };
  const at = `/api/groups/${GROUP_ID}`;

  const handleGetMessages = ({ url }: { url: string }) => {
    const parsed = new URL(url, 'http://localhost:4000');
    const before = parsed.searchParams.get('before');
    const live = state.messages.filter((m) => !state.deletedIds.has(m.id));
    if (!before) {
      return ok({ messages: live.slice(-50), hasMore: state.hasMore || live.length > 50 });
    }
    const idx = live.findIndex((m) => m.id === before);
    if (idx <= 0) return ok({ messages: [], hasMore: false });
    const start = Math.max(0, idx - 50);
    return ok({ messages: live.slice(start, idx), hasMore: start > 0 });
  };
  app.api.setRoute('GET', `${at}/messages`, handleGetMessages);
  app.api.setRoute('GET', `${at}/messages?*`, handleGetMessages);

  app.api.setRoute('POST', `${at}/messages`, ({ jsonBody }) => {
    const payload = jsonBody as { body: string; clientMessageId: string; mentionIds?: string[] };
    const existing = state.byClientId.get(payload.clientMessageId);
    if (existing) {
      return ok({ message: existing }, 200);
    }
    const id = `gmsg-${++state.nextId}`;
    const mentions = (payload.mentionIds ?? [])
      .map((uid) => app.server.group.members.find((m) => m.userId === uid))
      .filter((m): m is NonNullable<typeof m> => Boolean(m))
      .map((m) => ({ userId: m.userId, username: m.username }));
    const message: GroupMessage = {
      id,
      groupId: GROUP_ID,
      body: payload.body,
      createdAt: new Date(Date.parse('2026-12-24T10:10:00.000Z') + state.nextId * 1000).toISOString(),
      senderUserId: me.userId,
      senderName: me.displayName,
      senderAvatarUrl: me.avatarUrl,
      mentions,
    };
    state.byClientId.set(payload.clientMessageId, message);
    state.messages.push(message);
    return ok({ message }, 201);
  });

  for (const msg of state.messages) {
    app.api.setRoute('DELETE', `${at}/messages/${msg.id}`, () => {
      state.deletedIds.add(msg.id);
      return ok();
    });
  }

  app.api.setRoute('GET', `${at}/reports`, () => ok({ reports: state.reports }));
  app.api.setRoute('POST', '/api/reports', () => ok({}, 201));

  return state;
}
