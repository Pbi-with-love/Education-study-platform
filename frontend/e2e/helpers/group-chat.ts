import { E2E_ORIGIN } from './origin';
import type { Page } from '@playwright/test';
import type { Group, GroupLastSessionResponse, GroupMessage, RoomReportsResponse } from '@nexus/contracts';
import { GROUP_ID, makeGroup, maya, me, sam } from '../../tests/helpers/groups';

export interface GroupChatMockOptions {
  group?: Group;
  messages?: GroupMessage[];
  olderMessages?: GroupMessage[];
  lastSession?: GroupLastSessionResponse['lastSession'];
  reports?: RoomReportsResponse['reports'];
}

export async function installGroupChatMock(page: Page, options: GroupChatMockOptions = {}) {
  const group = options.group ?? makeGroup('owner');
  const olderMessages = [...(options.olderMessages ?? [])];
  const messages: GroupMessage[] = [
    ...(options.messages ?? [
      {
        id: 'gmsg-init-1',
        groupId: group.id,
        body: 'Welcome to DSA Club! Ready for tonight?',
        createdAt: '2026-12-23T18:00:00.000Z',
        senderUserId: maya.userId,
        senderName: maya.displayName,
        senderAvatarUrl: maya.avatarUrl,
        mentions: [],
      },
      {
        id: 'gmsg-init-2',
        groupId: group.id,
        body: 'Yes! @alexrivera let us review Dijkstra first.',
        createdAt: '2026-12-24T09:15:00.000Z',
        senderUserId: sam.userId,
        senderName: sam.displayName,
        senderAvatarUrl: sam.avatarUrl,
        mentions: [{ userId: me.userId, username: me.username }],
      },
    ]),
  ];
  const lastSession: GroupLastSessionResponse['lastSession'] =
    options.lastSession !== undefined
      ? options.lastSession
      : {
          sessionId: 'sess-last-1',
          startedAt: '2026-12-24T08:00:00.000Z',
          endedAt: '2026-12-24T08:52:00.000Z',
          goalsDone: 3,
          goalsTotal: 4,
          questions: { total: 2, answered: 2 },
          participants: [
            { ...me, focusMinutes: 25 },
            { ...maya, focusMinutes: 25 },
          ],
          guestCount: 1,
        };
  const reports: RoomReportsResponse['reports'] = [...(options.reports ?? [])];
  let seq = 100;

  const corsHeaders = {
    'access-control-allow-origin': E2E_ORIGIN,
    'access-control-allow-credentials': 'true',
  };

  await page.route('http://127.0.0.1:4999/api/groups**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method().toUpperCase();
    const path = url.pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        headers: corsHeaders,
        body: JSON.stringify(body),
      });

    if (method === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          ...corsHeaders,
          'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
          'access-control-allow-headers': 'Content-Type,Authorization',
        },
      });
    }

    if (method === 'GET' && path === '/api/groups') {
      return json(200, {
        ok: true,
        groups: [
          {
            id: group.id,
            name: group.name,
            icon: group.icon,
            color: group.color,
            memberCount: group.members.length,
            role: 'owner',
          },
        ],
        invitations: [],
      });
    }

    const base = `/api/groups/${group.id}`;
    if (method === 'GET' && path === base) {
      return json(200, { ok: true, group });
    }
    if (method === 'GET' && path === `${base}/room`) {
      return json(200, { ok: true, room: null });
    }
    if (method === 'GET' && path === `${base}/last-session`) {
      return json(200, { ok: true, lastSession });
    }
    if (method === 'GET' && path === `${base}/week`) {
      return json(200, { ok: true, week: { startsAt: '2026-12-21T00:00:00Z', endsAt: '2026-12-28T00:00:00Z', minutes: 0, goalMinutes: null, timeZone: group.timeZone } });
    }
    if (method === 'GET' && path === `${base}/challenge`) {
      return json(200, { ok: true, challenge: null, link: null });
    }
    if (method === 'GET' && path === `${base}/streak`) {
      return json(200, { ok: true, streak: { weeks: 2, thisWeek: true, timeZone: group.timeZone } });
    }
    if (method === 'GET' && path === `${base}/messages`) {
      const before = url.searchParams.get('before');
      if (before) {
        return json(200, { ok: true, messages: olderMessages, hasMore: false });
      }
      return json(200, { ok: true, messages, hasMore: olderMessages.length > 0 });
    }
    if (method === 'POST' && path === `${base}/messages`) {
      const payload = JSON.parse(req.postData() || '{}') as {
        body: string;
        clientMessageId: string;
        mentionIds?: string[];
      };
      const mentions = (payload.mentionIds ?? [])
        .map((id) => group.members.find((m) => m.userId === id))
        .filter((m): m is NonNullable<typeof m> => Boolean(m))
        .map((m) => ({ userId: m.userId, username: m.username }));
      const message: GroupMessage = {
        id: `gmsg-${++seq}`,
        groupId: group.id,
        body: payload.body,
        createdAt: new Date(Date.parse('2026-12-24T10:00:00.000Z') + seq * 1000).toISOString(),
        senderUserId: me.userId,
        senderName: me.displayName,
        senderAvatarUrl: me.avatarUrl,
        mentions,
      };
      messages.push(message);
      return json(201, { ok: true, message });
    }
    if (method === 'DELETE' && path.startsWith(`${base}/messages/`)) {
      const id = path.slice(`${base}/messages/`.length);
      const idx = messages.findIndex((m) => m.id === id);
      if (idx >= 0) messages.splice(idx, 1);
      return json(200, { ok: true });
    }
    if (method === 'GET' && path === `${base}/reports`) {
      return json(200, { ok: true, reports });
    }

    return route.fallback();
  });

  await page.route('http://127.0.0.1:4999/api/reports', async (route) => {
    const req = route.request();
    if (req.method().toUpperCase() === 'POST') {
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        headers: corsHeaders,
        body: JSON.stringify({ ok: true }),
      });
    }
    return route.fallback();
  });

  return { groupId: GROUP_ID, group, messages };
}
