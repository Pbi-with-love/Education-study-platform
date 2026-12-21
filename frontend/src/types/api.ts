export type ScreenId = 'landing' | 'login' | 'explore' | 'dashboard' | 'profile' | 'study';
export type AuthMode = 'login' | 'register';
export type ParticipantStatus = 'coding' | 'reading' | 'stuck';
export type RoomPhase = 'PROBLEM' | 'DISCUSSION' | 'SOLUTION';
export type PomodoroCycleType = 'focus' | 'short_break' | 'long_break';
export type PomodoroStatus = 'running' | 'paused';
export type ReactionType = '👍' | '🤯' | '❓' | '🔥' | '💯';

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  headline: string | null;
  level: number;
}

export interface Room {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  roomType: string;
  difficultyLevel: string;
  visibility: string;
  status: string;
  hostUserId: string;
  hostName: string;
  topic: string | null;
  participantCount: number;
  joinedAt?: string;
  lastJoinedAt?: string;
  coverImageUrl: string | null;
  activeSessionId: string | null;
  createdAt: string;
}

export interface Participant {
  socketId: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  headline: string | null;
  level: number;
  isMicOn: boolean;
  isCameraOn: boolean;
  isScreenSharing: boolean;
  status: ParticipantStatus;
}

export interface PomodoroState {
  roomId: string;
  cycleType: PomodoroCycleType;
  endsAt: number | null;
  status: PomodoroStatus;
  remainingMs: number | null;
}

export interface AiRoomMessage {
  id: string;
  roomId?: string;
  sessionId?: string;
  body: string;
  createdAt: string;
  senderUserId?: null;
  senderName: string;
  senderAvatarUrl: string | null;
  messageType?: 'ai';
  isQuestion?: boolean;
}

export interface AiPrivateMessage {
  id: string;
  body: string;
  createdAt: string;
  isQuestion?: boolean;
  senderName?: string;
  senderAvatarUrl?: string | null;
}

export interface ChatMessage {
  id: string;
  body: string;
  messageType: 'text' | 'ai';
  createdAt: string;
  senderUserId: string | null;
  senderName: string;
  senderAvatarUrl: string | null;
  roomId?: string;
  sessionId?: string;
}

export interface RoomQuestion {
  id: string;
  body: string;
  isAnonymous: boolean;
  senderUserId?: string;
  senderName: string;
  voteCount: number;
  voters?: Record<string, boolean>;
  createdAt: string;
}

export interface UnlockedAchievement {
  name: string;
  description: string;
  code: string;
  rarity: string;
}

export interface KnowledgeFeedItem {
  id: string;
  body: string;
  createdAt: string;
  messageType: 'ai' | 'text';
  roomId: string;
  roomTitle: string;
  senderName: string;
  reactionCount: number;
}

export interface TrendingTopic {
  id: string;
  name: string;
  category: string;
  slug: string;
  levelHint: string;
  roomCount: number;
  learnerCount: number;
}

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  headline: string | null;
  level: number;
  reputationScore: string;
}

export interface UserStats {
  roomsJoined: number;
  messagesSent: number;
  achievementCount: number;
}

export interface UserAchievement {
  code: string;
  name: string;
  description: string;
  icon_name?: string;
  rarity: string;
  earned_at: string;
}

export interface WeeklyMinutesItem {
  date: string;
  minutes: number;
}

export interface UserMetricsResponse {
  ok: boolean;
  weeklyMinutes: WeeklyMinutesItem[];
  totalMinutes: number;
  focusMinutes: number;
  roomsJoined: number;
  currentStreak: number;
  messagesSent?: number;
}

export interface SkillNode {
  name: string;
  category: string;
  slug: string;
  proficiencyScore: number;
  confidenceScore: number;
  sessionsJoined: number;
  totalMinutes: number;
}

export interface ActivityFeedItem {
  id: string;
  activity_type: string;
  entity_type: string;
  summary: string;
  metadata: Record<string, unknown>;
  created_at: string;
  actor_name: string;
  actor_avatar: string | null;
}

export interface LastSessionRoom {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  roomType: string;
  status: string;
  lastJoinedAt: string;
  hostName: string;
  topic: string | null;
  activeSessionId: string | null;
}

export interface RegisterPayload {
  email: string;
  password: string;
  username?: string;
  displayName?: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface AuthResponse { ok: boolean; accessToken: string; user: AuthUser; }
export interface MeResponse { ok: boolean; user: AuthUser; }
export interface LogoutResponse { ok: boolean; message: string; }
export interface RoomLobbyResponse { ok: boolean; publicRooms: Room[]; history: Room[]; }

export interface CreateRoomPayload {
  title: string;
  description?: string;
  topic?: string;
  roomType?: string;
  difficultyLevel?: string;
}

export interface CreateRoomResponse { ok: boolean; room: Room; }
export interface LeaveRoomResponse { ok: boolean; message: string; }
export interface KnowledgeFeedResponse { ok: boolean; feed: KnowledgeFeedItem[]; }
export interface LastSessionResponse { ok: boolean; room: LastSessionRoom | null; }
export interface SkillTreeResponse { ok: boolean; skills: SkillNode[]; }
export interface UserAchievementsResponse { ok: boolean; achievements: UserAchievement[]; }
export interface UserFeedResponse { ok: boolean; feed: ActivityFeedItem[]; }
export interface TrendingTopicsResponse { ok: boolean; topics: TrendingTopic[]; }

export interface JoinRoomResponse {
  ok: boolean;
  room: Room;
  sessionId: string;
  unlockedAchievement: UnlockedAchievement | null;
  messages: ChatMessage[];
}

export interface UserProfileResponse {
  ok: boolean;
  user: UserProfile;
  stats: UserStats;
  achievements: UserAchievement[];
}

export interface UpdateProfilePayload {
  displayName?: string;
  bio?: string;
  headline?: string;
  username?: string;
}

export interface UpdateProfileResponse {
  ok: boolean;
  user: {
    userId: string;
    username: string;
    displayName: string;
    bio: string | null;
    headline: string | null;
    avatarUrl: string | null;
    level: number;
    reputationScore: string;
  };
}
