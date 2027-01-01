import type {
  ActivityFeedItem,
  EntryDecision,
  OnboardingResponse,
  RoomPreviewResponse,
  TopicsResponse,
  Goal,
  ParticipantStatus,
  Question,
  RoomPhase,
  RoomSnapshot,
  SessionSummaryResponse,
} from '@nexus/contracts';

export const fixtureUser = {
  id: 'user-1',
  email: 'alex@example.com',
  username: 'alexrivera',
  displayName: 'Alex Rivera',
  avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=alex',
  headline: 'Distributed Systems Learner',
  level: 4,
};

export const fixtureOtherUser = {
  id: 'user-2',
  email: 'maya@example.com',
  username: 'mayachen',
  displayName: 'Maya Chen',
  avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=maya',
  headline: 'ML Researcher',
  level: 6,
};

export const fixturePublicRoom = {
  id: 'room-1',
  title: 'DSA - Graph Sprint',
  slug: 'dsa-graph-sprint',
  description: 'Focused graph algorithms practice with live discussion.',
  roomType: 'focus',
  difficultyLevel: 'intermediate',
  visibility: 'public',
  maxCapacity: 10,
  status: 'active',
  hostUserId: 'user-1',
  hostName: 'Alex Rivera',
  topic: 'Algorithms',
  state: 'open' as const,
  participantCount: 2,
  coverImageUrl: null,
  activeSessionId: 'session-1',
  createdAt: '2026-12-20T10:00:00.000Z',
};

export const fixtureHistoryRoom = {
  id: 'room-2',
  title: 'React Architecture Clinic',
  slug: 'react-architecture-clinic',
  description: 'Deep dive into state management and hooks.',
  roomType: 'discussion',
  difficultyLevel: 'advanced',
  visibility: 'public',
  maxCapacity: 10,
  status: 'active',
  hostUserId: 'user-2',
  hostName: 'Maya Chen',
  topic: 'Frontend',
  state: 'open' as const,
  participantCount: 1,
  joinedAt: '2026-12-19T12:00:00.000Z',
  lastJoinedAt: '2026-12-20T09:00:00.000Z',
  coverImageUrl: null,
  activeSessionId: 'session-2',
  createdAt: '2026-12-18T10:00:00.000Z',
};

export const fixtureLobby = {
  ok: true,
  publicRooms: [fixturePublicRoom],
  history: [fixtureHistoryRoom],
  hasMore: false,
};

export const fixtureLastSession = {
  ok: true,
  room: {
    id: fixtureHistoryRoom.id,
    title: fixtureHistoryRoom.title,
    slug: fixtureHistoryRoom.slug,
    description: fixtureHistoryRoom.description,
    roomType: fixtureHistoryRoom.roomType,
    status: fixtureHistoryRoom.status,
    lastJoinedAt: fixtureHistoryRoom.lastJoinedAt,
    hostName: fixtureHistoryRoom.hostName,
    topic: fixtureHistoryRoom.topic,
    activeSessionId: fixtureHistoryRoom.activeSessionId,
    state: 'open' as const,
    participantCount: 3,
    join: { allowed: true, code: null } as EntryDecision,
  },
};

type RoomPreview = NonNullable<RoomPreviewResponse['preview']>;

export function fixturePreview(
  overrides: {
    roomId?: string;
    join?: EntryDecision;
    silent?: EntryDecision;
    preview?: Partial<RoomPreview> | null;
  } = {},
): RoomPreviewResponse {
  return {
    ok: true,
    roomId: overrides.roomId ?? fixturePublicRoom.id,
    join: overrides.join ?? { allowed: true, code: null },
    silent: overrides.silent ?? { allowed: true, code: null },
    preview:
      overrides.preview === null
        ? null
        : {
            slug: fixturePublicRoom.slug,
            title: fixturePublicRoom.title,
            description: fixturePublicRoom.description,
            topic: fixturePublicRoom.topic,
            difficultyLevel: fixturePublicRoom.difficultyLevel,
            roomType: fixturePublicRoom.roomType,
            visibility: 'public',
            hostName: fixturePublicRoom.hostName,
            maxCapacity: 10,
            participantCount: 3,
            state: 'open',
            phase: 'DISCUSSION',
            timer: null,
            serverTime: Date.now(),
            ...overrides.preview,
          },
  };
}

export const fixtureTopics: TopicsResponse = {
  ok: true,
  topics: [
    { id: 'topic-1', slug: 'algorithms', name: 'Algorithms', category: 'programming', levelHint: null },
    { id: 'topic-2', slug: 'system-design', name: 'System Design', category: 'engineering', levelHint: null },
  ],
};

export const fixtureParticipant = {
  socketId: 'sock-maya',
  userId: fixtureOtherUser.id,
  username: fixtureOtherUser.username,
  displayName: fixtureOtherUser.displayName,
  avatarUrl: fixtureOtherUser.avatarUrl,
  headline: fixtureOtherUser.headline,
  level: fixtureOtherUser.level,
  isMicOn: true,
  isCameraOn: false,
  isScreenSharing: false,
  status: 'coding' as ParticipantStatus,
};

export const fixtureJoinResponse = {
  ok: true,
  room: { ...fixturePublicRoom, participantCount: 0 },
  sessionId: 'session-1',
  unlockedAchievement: null,
  messages: [
    {
      id: 'msg-hist-1',
      questionId: null as string | null,
      body: 'Welcome to the graph sprint!',
      messageType: 'text',
      createdAt: '2026-12-20T10:05:00.000Z',
      senderUserId: fixtureOtherUser.id,
      senderName: fixtureOtherUser.displayName,
      senderAvatarUrl: fixtureOtherUser.avatarUrl,
      mentions: [] as { userId: string; username: string }[],
    },
  ],
};

export const fixtureSelfLiveParticipant = {
  userId: fixtureUser.id,
  username: fixtureUser.username,
  displayName: fixtureUser.displayName,
  avatarUrl: fixtureUser.avatarUrl,
  headline: fixtureUser.headline,
  level: fixtureUser.level,
  role: 'host' as const,
  connected: true,
  // The older-tab rule compares this with FakeSocket.id
  socketId: 'fake-socket-id',
  isMicOn: false,
  isCameraOn: false,
  isScreenSharing: false,
  status: 'reading' as const,
};

export const fixtureOtherLiveParticipant = {
  userId: fixtureOtherUser.id,
  username: fixtureOtherUser.username,
  displayName: fixtureOtherUser.displayName,
  avatarUrl: fixtureOtherUser.avatarUrl,
  headline: fixtureOtherUser.headline,
  level: fixtureOtherUser.level,
  role: 'member' as const,
  connected: true,
  socketId: 'sock-maya',
  isMicOn: true,
  isCameraOn: false,
  isScreenSharing: false,
  status: 'coding' as ParticipantStatus,
};

export const fixtureSnapshot: RoomSnapshot = {
  roomId: fixturePublicRoom.id,
  sessionId: 'session-1',
  isLurker: false,
  phase: 'DISCUSSION' as RoomPhase,
  timer: null,
  controllerUserId: 'user-1',
  groupId: null,
  viewerCount: 0,
  previewEnabled: true,
  previewRevision: 0,
  previewPending: false,
  goals: [] as { userId: string; goals: Goal[] }[],
  questions: [] as Question[],
  myQuestions: { askedIds: [] as string[], votedIds: [] as string[] },
  get serverTime() {
    return Date.now();
  },
  participants: [fixtureSelfLiveParticipant, fixtureOtherLiveParticipant],
  messages: fixtureJoinResponse.messages.map((m) => ({
    ...m,
    reactions: [] as { reaction: string; userId: string; username: string }[],
  })),
};

export const fixtureTrendingTopics = {
  ok: true,
  topics: [
    {
      id: 'topic-1',
      name: 'Algorithms',
      category: 'programming',
      slug: 'algorithms',
      levelHint: 'intermediate',
      roomCount: 3,
      learnerCount: 24,
    },
    {
      id: 'topic-2',
      name: 'System Design',
      category: 'engineering',
      slug: 'system-design',
      levelHint: 'advanced',
      roomCount: 2,
      learnerCount: 18,
    },
  ],
};

export const fixtureKnowledgeFeed = {
  ok: true,
  feed: [
    {
      id: 'kf-1',
      body: 'Use BFS for unweighted shortest paths in O(V + E) time.',
      createdAt: '2026-12-20T10:15:00.000Z',
      messageType: 'ai' as const,
      roomId: 'room-1',
      roomTitle: 'DSA - Graph Sprint',
      senderName: 'AI Assistant',
      reactionCount: 5,
    },
  ],
};

export const fixtureUserProfile = {
  ok: true,
  user: {
    id: fixtureUser.id,
    email: fixtureUser.email,
    username: fixtureUser.username,
    displayName: fixtureUser.displayName,
    avatarUrl: fixtureUser.avatarUrl,
    bio: 'Exploring graph theory and distributed consensus.',
    headline: fixtureUser.headline,
    level: fixtureUser.level,
    reputationScore: '240.00',
  },
  stats: {
    roomsJoined: 12,
    messagesSent: 85,
    achievementCount: 2,
  },
  achievements: [
    {
      code: 'FIRST_ROOM',
      name: 'First Room',
      description: 'Joined your first study room.',
      rarity: 'common',
      earned_at: '2026-12-15T08:00:00.000Z',
    },
  ],
};

export const fixtureUserMetrics = {
  ok: true,
  weeklyMinutes: [
    { date: '2026-12-14', minutes: 45 },
    { date: '2026-12-15', minutes: 90 },
    { date: '2026-12-16', minutes: 60 },
    { date: '2026-12-17', minutes: 0 },
    { date: '2026-12-18', minutes: 75 },
    { date: '2026-12-19', minutes: 30 },
    { date: '2026-12-20', minutes: 60 },
  ],
  totalMinutes: 360,
  focusMinutes: 240,
  roomsJoined: 12,
  currentStreak: 4,
  messagesSent: 85,
};

export const fixtureSkillTree = {
  ok: true,
  skills: [
    {
      name: 'Algorithms',
      category: 'programming',
      slug: 'algorithms',
      proficiencyScore: 0,
      confidenceScore: 0,
      sessionsJoined: 6,
      totalMinutes: 210,
    },
    {
      name: 'System Design',
      category: 'engineering',
      slug: 'system-design',
      proficiencyScore: 0,
      confidenceScore: 0,
      sessionsJoined: 4,
      totalMinutes: 150,
    },
  ],
};

export const fixtureUserAchievements = {
  ok: true,
  achievements: [
    {
      code: 'FIRST_ROOM',
      name: 'First Room',
      description: 'Joined your first study room.',
      icon_name: 'trophy',
      rarity: 'common',
      earned_at: '2026-12-15T08:00:00.000Z',
    },
    {
      code: 'FOCUS_MASTER',
      name: 'Focus Master',
      description: 'Completed 5 Pomodoro focus sessions.',
      icon_name: 'flame',
      rarity: 'rare',
      earned_at: '2026-12-18T14:00:00.000Z',
    },
  ],
};

export const fixtureAchievementEarnedFeedItem: ActivityFeedItem = {
  id: 'act-ach-1',
  activity_type: 'achievement_earned',
  entity_type: 'achievement',
  entity_id: null,
  summary: 'Earned First Room',
  metadata: { code: 'FIRST_ROOM', rarity: 'common', name: 'First Room' },
  created_at: '2026-12-19T15:00:00.000Z',
  actor_name: 'Alex Rivera',
  actor_avatar: fixtureUser.avatarUrl,
};

export const fixtureUserFeed = {
  ok: true,
  feed: [
    {
      id: 'act-1',
      activity_type: 'room_join',
      entity_type: 'room',
      entity_id: null as string | null,
      summary: 'Joined DSA - Graph Sprint',
      metadata: {},
      created_at: '2026-12-20T09:30:00.000Z',
      actor_name: 'Alex Rivera',
      actor_avatar: fixtureUser.avatarUrl,
    },
    fixtureAchievementEarnedFeedItem,
  ],
};

export const fixtureOnboarding: OnboardingResponse = {
  ok: true,
  onboarding: {
    done: true,
    topics: [],
    level: null,
    goal: null,
    timeZone: null,
  },
};

export const fixtureOnboardingWithTopics: OnboardingResponse = {
  ok: true,
  onboarding: {
    done: true,
    topics: [{ id: 'topic-1', slug: 'algorithms', name: 'Algorithms' }],
    level: 'intermediate',
    goal: 'Prepare for systems interviews',
    timeZone: 'Europe/Berlin',
  },
};

export const fixtureOnboardingPending: OnboardingResponse = {
  ok: true,
  onboarding: {
    done: false,
    topics: [],
    level: null,
    goal: null,
    timeZone: null,
  },
};

export const fixtureSessionStudiedFeedItem: ActivityFeedItem = {
  id: 'act-session-1',
  activity_type: 'session_studied',
  entity_type: 'session',
  entity_id: 'session-1',
  summary: 'Studied 42 min in DSA - Graph Sprint',
  metadata: { roomId: 'room-1', studyMinutes: 42, focusMinutes: 25 },
  created_at: '2026-12-20T11:00:00.000Z',
  actor_name: 'Alex Rivera',
  actor_avatar: fixtureUser.avatarUrl,
};

export const fixtureSessionSummary: SessionSummaryResponse = {
  ok: true,
  summary: {
    sessionId: 'session-1',
    startedAt: '2026-12-20T10:00:00.000Z',
    endedAt: '2026-12-20T10:42:00.000Z',
    room: {
      id: 'room-1',
      title: 'DSA - Graph Sprint',
      goalsDone: 3,
      goalsTotal: 5,
    },
    me: {
      studyMinutes: 42,
      focusMinutes: 25,
      goals: [
        { id: 'g-1', text: 'Finish Dijkstra notes', done: true },
        { id: 'g-2', text: 'Solve 2 BFS problems', done: false },
      ],
    },
    questions: { total: 2, answered: 1 },
    participants: [
      {
        userId: fixtureUser.id,
        username: fixtureUser.username,
        displayName: fixtureUser.displayName,
        avatarUrl: fixtureUser.avatarUrl,
        focusMinutes: 25,
      },
      {
        userId: fixtureOtherUser.id,
        username: fixtureOtherUser.username,
        displayName: fixtureOtherUser.displayName,
        avatarUrl: fixtureOtherUser.avatarUrl,
        focusMinutes: 20,
      },
    ],
  },
};
