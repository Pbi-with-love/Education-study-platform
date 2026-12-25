import { E2E_ORIGIN } from './origin';
import type { Page } from '@playwright/test';
import type { Buddies, Buddy, FollowEntry, Person, Ranking, Sharing, SocialProfile } from '@nexus/contracts';
import type { SocialFeedItem } from '../../src/features/social/rules';
import {
  fixtureFeedNote,
  fixtureRankingOff,
  makeBuddy,
  makeFollowEntry,
  socialEmptySharing,
  socialMaya,
  socialNora,
  socialSam,
} from '../../tests/helpers/social';

export interface SocialState {
  sharing: Sharing;
  ranking: Ranking;
  buddiesOn: boolean;
  /** Why the list is empty, when it is. */
  reason: Exclude<Buddies['reason'], null>;
  buddies: Buddy[];
  following: FollowEntry[];
  followers: FollowEntry[];
  removed: FollowEntry[];
  feed: SocialFeedItem[];
  people: Person[];
}

export function emptySocialState(over: Partial<SocialState> = {}): SocialState {
  return {
    sharing: { ...socialEmptySharing },
    ranking: { ...fixtureRankingOff.ranking },
    buddiesOn: false,
    reason: 'off',
    buddies: [],
    following: [],
    followers: [],
    removed: [],
    feed: [],
    people: [socialMaya, socialSam, socialNora],
    ...over,
  };
}

const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000).toISOString();

export function filledSocialState(): SocialState {
  const by = (id: string, person: Person, hoursAgo: number) => ({ id, at: at(hoursAgo), person });
  return emptySocialState({
    sharing: { ...socialEmptySharing, sessions: true },
    buddiesOn: true,
    reason: 'none',
    buddies: [
      makeBuddy(),
      makeBuddy({ person: socialNora, level: null, dayPart: 'morning' }),
    ],
    following: [makeFollowEntry(socialMaya)],
    followers: [makeFollowEntry(socialMaya), makeFollowEntry(socialSam)],
    removed: [makeFollowEntry(socialNora)],
    feed: [
      {
        ...by('f1', socialMaya, 1),
        kind: 'sessions',
        studyMinutes: 52,
        focusMinutes: 25,
        topic: { id: 't', name: 'Graphs' },
      },
      { ...by('f2', socialMaya, 2), kind: 'goals', count: 3 },
      { ...by('f3', socialMaya, 5), kind: 'achievements', code: 'owl', name: 'Night owl', rarity: 'epic' },
      { ...by('f4', socialMaya, 26), kind: 'notes', note: fixtureFeedNote, post: null },
      {
        ...by('f5', socialSam, 30),
        kind: 'notes',
        note: null,
        post: {
          id: 'post-1',
          title: 'Union find in plain words',
          excerpt: 'Path compression keeps the trees flat, so each later find costs almost nothing.',
          author: socialSam,
          publishedAt: at(30),
          editedAt: null,
          helpfulCount: 2,
          isCovered: false,
        },
      },
      {
        ...by('f6', socialNora, 50),
        kind: 'notes',
        note: null,
        post: {
          id: 'post-2',
          title: 'A reported post',
          excerpt: 'Covered words.',
          author: socialNora,
          publishedAt: at(50),
          editedAt: null,
          helpfulCount: 0,
          isCovered: true,
        },
      },
    ],
  });
}

export const LONG_NAME = 'Bartholomew'.repeat(6).slice(0, 60);

/** 45 people, 60 feed items, a 60 character name and a 300 character excerpt without spaces. */
export function longSocialState(): SocialState {
  const long: Person = { userId: 'user-long', username: 'l'.repeat(30), displayName: LONG_NAME, avatarUrl: null };
  const people = Array.from({ length: 45 }, (_, i) =>
    i === 0
      ? long
      : { userId: `p-${i}`, username: `person${i}`, displayName: `Person ${i}`, avatarUrl: null },
  );
  const entries = people.map((person) => makeFollowEntry(person));
  const state = filledSocialState();
  return {
    ...state,
    people: [long, ...state.people],
    buddies: [makeBuddy({ person: long, topics: [{ id: 'x', name: 'T'.repeat(60) }] })],
    following: entries,
    followers: entries,
    removed: entries.slice(0, 2),
    feed: [
      {
        id: 'long-post',
        at: at(1),
        person: long,
        kind: 'notes',
        note: null,
        post: {
          id: 'post-long',
          title: 'T'.repeat(80),
          excerpt: 'e'.repeat(300),
          author: long,
          publishedAt: at(1),
          editedAt: null,
          helpfulCount: 0,
          isCovered: false,
        },
      },
      ...Array.from({ length: 59 }, (_, i): SocialFeedItem => ({
        id: `g${i}`,
        at: at(i + 2),
        person: i % 2 ? long : socialMaya,
        kind: 'goals',
        count: (i % 4) + 1,
      })),
    ],
  };
}

const PAGE = 20;

/** The social endpoints over one state the test may read and change. Later installs win. */
export async function installSocialMock(page: Page, state: SocialState = emptySocialState()) {
  await page.route('http://127.0.0.1:4999/api/social/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const [, , , area, id] = url.pathname.split('/');
    const headers = {
      'access-control-allow-origin': E2E_ORIGIN,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET,PUT,DELETE,OPTIONS',
      'access-control-allow-headers': 'Content-Type,Authorization',
    };
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const json = (body: object, status = 200) =>
      route.fulfill({
        status,
        headers,
        contentType: 'application/json',
        body: JSON.stringify({ ok: status < 400, ...body }),
      });

    const person = state.people.find((p) => p.userId === id);
    const without = (list: FollowEntry[]) => list.filter((entry) => entry.person.userId !== id);
    const has = (list: FollowEntry[]) => list.some((entry) => entry.person.userId === id);
    const paged = <T,>(items: T[]) => {
      const start = Number(url.searchParams.get('before') ?? 0);
      const next = start + PAGE < items.length ? String(start + PAGE) : null;
      return { items: items.slice(start, start + PAGE), nextCursor: next };
    };

    if (area === 'ranking') {
      if (method === 'PUT') {
        const { on } = request.postDataJSON() as { on: boolean };
        state.ranking = {
          ...state.ranking,
          on,
          me: on ? { minutes: 0, place: null } : null,
          top: [],
        };
        return json({ on });
      }
      return json({ ranking: state.ranking });
    }
    if (area === 'sharing') {
      if (method === 'PUT') Object.assign(state.sharing, request.postDataJSON());
      return json({ sharing: state.sharing });
    }
    if (area === 'buddies') {
      if (method === 'PUT') {
        state.buddiesOn = (request.postDataJSON() as { on: boolean }).on;
        return json({ on: state.buddiesOn });
      }
      if (method === 'DELETE') {
        state.buddies = state.buddies.filter((b) => b.person.userId !== id);
        return json({});
      }
      const people = state.buddiesOn ? state.buddies : [];
      return json({
        buddies: {
          on: state.buddiesOn,
          reason: people.length ? null : state.buddiesOn ? state.reason : 'off',
          people,
          nextAt: state.buddiesOn ? '2026-12-31T00:00:00.000Z' : null,
        },
      });
    }
    if (area === 'feed') {
      const { items, nextCursor } = paged(state.feed);
      return json({ items, nextCursor });
    }
    if (area === 'people') {
      if (!person) return json({ code: 'USER_NOT_FOUND', message: 'No such user.' }, 404);
      const profile: SocialProfile = {
        person,
        isMe: false,
        isFollowing: has(state.following),
        followsMe: has(state.followers),
        canFollow: !has(state.following),
        isRemoved: has(state.removed),
        counts: { followers: 4, following: 2 },
        desk: null,
      };
      return json({ profile });
    }
    if (area === 'following' || area === 'followers' || area === 'removed') {
      if (method === 'PUT' && person) {
        state.following = [makeFollowEntry(person), ...without(state.following)];
        state.buddies = state.buddies.filter((b) => b.person.userId !== id);
      }
      if (method === 'DELETE') {
        if (area === 'followers' && person) {
          state.followers = without(state.followers);
          state.removed = [makeFollowEntry(person), ...without(state.removed)];
        } else {
          state[area] = without(state[area]);
        }
      }
      if (method !== 'GET') return json({});
      const { items, nextCursor } = paged(state[area]);
      return json({ people: items, nextCursor });
    }
    return json({ code: 'NOT_FOUND', message: 'Unknown.' }, 404);
  });
  return state;
}
