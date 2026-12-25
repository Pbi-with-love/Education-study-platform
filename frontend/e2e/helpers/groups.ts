import { E2E_ORIGIN } from './origin';
import type { Page } from '@playwright/test';
import type {
  Group,
  GroupLastSessionResponse,
  GroupWeek,
  GroupChallengeResponse,
  GroupRole,
  GroupsResponse,
  Room,
} from '@nexus/contracts';
import { fixtureOtherUser, fixturePublicRoom } from '../../tests/helpers/fixtures';
import { GROUP_ID, makeGroup, maya, me, member, sam } from '../../tests/helpers/groups';

export { GROUP_ID, makeGroup, maya, me, member, sam };

const CORS = {
  'access-control-allow-origin': E2E_ORIGIN,
  'access-control-allow-credentials': 'true',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'access-control-allow-headers': 'Content-Type,Authorization',
};

export interface GroupWorld {
  group: Group;
  /** What I am in the group; `null`: not a member. */
  role: GroupRole | null;
  exists: boolean;
  invitations: GroupsResponse['invitations'];
  room: Room | null;
  lastSession: GroupLastSessionResponse['lastSession'];
  week: GroupWeek;
  challenge: GroupChallengeResponse['challenge'];
  link: GroupChallengeResponse['link'];
  weeks: number;
  /** Parts that answer with a server error. */
  broken: Set<string>;
  /** Parts whose answer is held back. */
  held: Set<string>;
  release: () => void;
}

export const inviteCode = 'e2e-code';
export const room: Room = { ...fixturePublicRoom, state: 'focusing', participantCount: 3 };
export const lastSession: GroupLastSessionResponse['lastSession'] = {
  sessionId: 'session-1',
  startedAt: '2026-12-18T10:00:00.000Z',
  endedAt: '2026-12-18T11:05:00.000Z',
  goalsDone: 3,
  goalsTotal: 5,
  questions: { total: 4, answered: 2 },
  participants: [
    { ...me, focusMinutes: 50 },
    { ...maya, focusMinutes: 25 },
  ],
  guestCount: 1,
};

/** A small group server behind the mocked API. Call after installMockApi. */
export async function installGroupsApi(page: Page, initial: Partial<GroupWorld> = {}) {
  let waiting: (() => void)[] = [];
  const world: GroupWorld = {
    group: makeGroup('owner'),
    role: 'owner',
    exists: false,
    invitations: [],
    room: null,
    lastSession: null,
    week: { startsAt: '2026-12-21T00:00:00Z', endsAt: '2026-12-28T00:00:00Z', minutes: 0, goalMinutes: null, timeZone: 'UTC' },
    challenge: null,
    link: null,
    weeks: 0,
    broken: new Set(),
    held: new Set(),
    release: () => {
      world.held.clear();
      waiting.forEach((go) => go());
      waiting = [];
    },
    ...initial,
  };

  await page.route(/^http:\/\/127\.0\.0\.1:4999\/api\/groups(\/[^?]*)?(\?.*)?$/, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const rest = url.pathname.slice('/api/groups'.length).replace(`/${GROUP_ID}`, '');
    const body = (req.postDataJSON() ?? {}) as Record<string, string>;
    const part = url.pathname === '/api/groups' ? 'list' : rest.slice(1) || 'group';
    if (method === 'GET' && world.held.has(part)) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    }

    const answer = (status: number, data: object) =>
      route.fulfill({
        status,
        headers: CORS,
        contentType: 'application/json',
        body: JSON.stringify({ ok: status < 300, ...data }),
      });
    const refuse = (status: number, code: string) => answer(status, { code, message: code });
    if (method === 'GET' && world.broken.has(part)) return refuse(500, 'INTERNAL');

    const { group } = world;
    const brief = {
      id: group.id,
      name: group.name,
      icon: group.icon,
      color: group.color,
      memberCount: group.members.length,
    };

    if (part === 'list') {
      if (method === 'POST') {
        world.group = makeGroup('owner', {
          ...body,
          members: [member(me, 'owner')],
        } as Partial<Group>);
        world.exists = true;
        world.role = 'owner';
        return answer(201, { group: world.group });
      }
      const groups = world.exists && world.role ? [{ ...brief, role: world.role }] : [];
      return answer(200, { groups, invitations: world.invitations });
    }
    if (rest === '/preview') {
      return answer(200, {
        group: { ...brief, ownerName: fixtureOtherUser.displayName },
        isMember: false,
        isFull: group.members.length >= 12,
      });
    }
    if (rest === '/join') {
      world.exists = true;
      world.role = 'member';
      world.group = makeGroup('member');
      world.invitations = [];
      return answer(200, { group: world.group });
    }
    if (!world.exists || !world.role) return refuse(404, 'GROUP_NOT_FOUND');
    if (rest === '') {
      if (method === 'PATCH') world.group = { ...group, ...body } as Group;
      return answer(200, { group: world.group });
    }
    if (rest === '/room') return answer(method === 'POST' ? 201 : 200, { room: method === 'POST' ? room : world.room });
    if (rest === '/last-session') return answer(200, { lastSession: world.lastSession });
    if (method === 'GET' && rest === '/week') return answer(200, { week: world.week });
    if (method === 'GET' && rest === '/challenge') return answer(200, { challenge: world.challenge, link: world.link });
    if (rest === '/streak') {
      return answer(200, { streak: { weeks: world.weeks, thisWeek: false, timeZone: group.timeZone } });
    }
    if (rest === '/invite-link') {
      const inviteLink = { code: inviteCode, expiresAt: '2027-01-01T10:00:00.000Z' };
      world.group = { ...group, inviteLink: method === 'POST' ? inviteLink : null };
      return answer(method === 'POST' ? 201 : 200, method === 'POST' ? { inviteLink } : {});
    }
    if (rest === '/invitations') {
      const person = { userId: 'user-9', username: body.username, displayName: 'Li Wei', avatarUrl: null };
      world.group = { ...group, invitations: [{ person, createdAt: '2026-12-24T10:00:00.000Z' }] };
      return answer(201, {});
    }
    if (rest === '/leave') {
      world.role = null;
      world.exists = false;
      return answer(200, {});
    }
    if (rest === '/owner') {
      world.group = makeGroup('member');
      world.role = 'member';
      return answer(200, { group: world.group });
    }
    return answer(200, { group: world.group });
  });
  return world;
}
