import type {
  Buddies,
  BuddiesResponse,
  Buddy,
  FollowEntry,
  FollowListResponse,
  Person,
  PublicNote,
  RankingResponse,
  Sharing,
  SharingResponse,
  SocialFeedResponse,
  SocialProfile,
  SocialProfileResponse,
} from '@nexus/contracts';
import { fixtureOtherUser, fixtureUser } from './fixtures';

export const socialMe: Person = {
  userId: fixtureUser.id,
  username: fixtureUser.username,
  displayName: fixtureUser.displayName,
  avatarUrl: fixtureUser.avatarUrl,
};

export const socialMaya: Person = {
  userId: fixtureOtherUser.id,
  username: fixtureOtherUser.username,
  displayName: fixtureOtherUser.displayName,
  avatarUrl: fixtureOtherUser.avatarUrl,
};

export const socialSam: Person = {
  userId: 'user-3',
  username: 'samlee',
  displayName: 'Sam Lee',
  avatarUrl: null,
};

export const socialNora: Person = {
  userId: 'user-4',
  username: 'norakim',
  displayName: 'Nora Kim',
  avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=nora',
};

export const socialEmptySharing: Sharing = {
  sessions: false,
  goals: false,
  achievements: false,
  notes: false,
};

export const fixtureSocialSharingEmpty: SharingResponse = {
  ok: true,
  sharing: { ...socialEmptySharing },
};

export const fixtureSocialBuddiesOff: BuddiesResponse = {
  ok: true,
  buddies: {
    on: false,
    reason: 'off',
    people: [],
    nextAt: null,
  },
};

export const fixtureSocialEmptyList: FollowListResponse = {
  ok: true,
  people: [],
  nextCursor: null,
};

export const fixtureSocialEmptyFeed: SocialFeedResponse = {
  ok: true,
  items: [],
  nextCursor: null,
};

export function makeSocialProfile(overrides: Partial<SocialProfile> = {}): SocialProfileResponse {
  return {
    ok: true,
    profile: {
      person: socialMaya,
      isMe: false,
      isFollowing: false,
      followsMe: false,
      canFollow: true,
      isRemoved: false,
      counts: { followers: 4, following: 2 },
      desk: null,
      ...overrides,
    },
  };
}

export function makeFollowEntry(
  person: Person,
  since = '2026-12-20T10:00:00.000Z',
): FollowEntry {
  return { person, since };
}

export function makeBuddy(overrides: Partial<Buddy> = {}): Buddy {
  return {
    person: socialSam,
    topics: [{ id: 'topic-1', name: 'Graphs' }],
    level: 'intermediate',
    dayPart: 'evening',
    ...overrides,
  };
}

export function makeBuddies(overrides: Partial<Buddies> = {}): BuddiesResponse {
  return {
    ok: true,
    buddies: {
      on: true,
      reason: null,
      people: [makeBuddy()],
      nextAt: '2026-12-31T00:00:00.000Z',
      ...overrides,
    },
  };
}

export const fixtureFeedNote: PublicNote = {
  id: 'note-feed-1',
  body: 'Breadth-first search visits vertices level by level.',
  saidAt: '2026-12-23T09:00:00.000Z',
  contributor: {
    userId: socialSam.userId,
    displayName: socialSam.displayName,
    avatarUrl: socialSam.avatarUrl,
  },
  pinnedBy: socialMaya,
};

export const fixtureRankingOff: RankingResponse = {
  ok: true,
  ranking: {
    on: false,
    week: { startsAt: '2026-12-21T00:00:00Z', endsAt: '2026-12-28T00:00:00Z' },
    me: null,
    top: [],
  },
};

export const defaultSocialRoutes = {
  'GET /api/social/ranking': { status: 200, body: fixtureRankingOff },
  'GET /api/social/sharing': { status: 200, body: fixtureSocialSharingEmpty },
  'GET /api/social/buddies': { status: 200, body: fixtureSocialBuddiesOff },
  'GET /api/social/feed': { status: 200, body: fixtureSocialEmptyFeed },
  'GET /api/social/following': { status: 200, body: fixtureSocialEmptyList },
  'GET /api/social/followers': { status: 200, body: fixtureSocialEmptyList },
  'GET /api/social/removed': { status: 200, body: fixtureSocialEmptyList },
} as const;
