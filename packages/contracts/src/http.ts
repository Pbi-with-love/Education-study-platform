import { inputText } from './text.ts';
import { z } from 'zod';
import { entryRequestIdSchema, type RoomEntry } from './hall.ts';
import type { ParticipantStatus, PomodoroCycleType, StudyPresence } from './socket.ts';

const required = 'Email and password are required.';
const titleRequired = 'Room title is required.';
const text = (field: string) => inputText(field + ' must be a string.');
const limited = (field: string, max: number) =>
  text(field).max(max, field + ' must be at most ' + max + ' characters.').optional();
const names = { username: limited('username', 50), displayName: limited('displayName', 100) };

// Unusable time-zone hints must never prevent authentication.
export const refreshSchema = z.object({ timeZone: inputText().optional().catch(undefined) });
export type RefreshPayload = z.infer<typeof refreshSchema>;
export const loginSchema = refreshSchema.extend({
  email: inputText(required).min(1, required),
  password: inputText(required).min(1, required),
});
export type LoginPayload = z.infer<typeof loginSchema>;

export const registerSchema = loginSchema.extend({
  password: loginSchema.shape.password.min(8, 'Password must be at least 8 characters.'),
  ...names,
});
export type RegisterPayload = z.infer<typeof registerSchema>;

export const createRoomSchema = z.object({
  title: inputText(titleRequired).trim().min(1, titleRequired)
    .max(160, 'Room title must be at most 160 characters.'),
  description: text('description').optional(),
  visibility: z.enum(['public', 'private']).optional(),
  maxCapacity: z.number().int().min(2).max(20).optional(),
  topic: limited('topic', 100),
  roomType: z.enum(['focus', 'discussion', 'mixed', 'private', 'chill'], 'Invalid roomType.').optional(),
  difficultyLevel: z.enum(['beginner', 'intermediate', 'advanced'], 'Invalid difficultyLevel.').optional(),
  requestId: entryRequestIdSchema.optional(),
});
const roomState = z.enum(['open', 'focusing', 'break']);
export type RoomState = z.infer<typeof roomState>;
export const roomsQuerySchema = z.object({
  sort: z.enum(['popular', 'for_you']).optional(),
  topic: inputText().max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
  level: createRoomSchema.shape.difficultyLevel,
  state: roomState.optional(),
  q: inputText().trim().min(1).max(100).optional(),
  page: inputText().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(100)).default(1),
});
export type RoomsQuery = z.infer<typeof roomsQuerySchema>;
export type CreateRoomPayload = z.infer<typeof createRoomSchema>;

export const sessionParamsSchema = z.object({ sessionId: z.guid('Invalid sessionId.').toLowerCase() });
export const roomParamsSchema = z.object({ roomId: z.guid('Invalid roomId.').toLowerCase() });
export const inviteParamsSchema = z.object({ inviteId: z.guid('Invalid inviteId.') });
export const memberParamsSchema = roomParamsSchema.extend({ userId: z.guid('Invalid userId.').toLowerCase() });
export const previewKeySchema = inputText();
export const previewQuerySchema = z.object({ inviteCode: limited('inviteCode', 64) });
const legacyJoinRoomSchema = previewQuerySchema.extend({ silent: z.boolean().optional() });
const visibleJoinRoomSchema = legacyJoinRoomSchema.extend({ requestId: entryRequestIdSchema.optional() });
export const joinRoomSchema = z.union([
  // Silent preflight retains the legacy shape, including its treatment of extra fields.
  legacyJoinRoomSchema.extend({ silent: z.literal(true) }),
  visibleJoinRoomSchema,
]).transform((payload): z.output<typeof visibleJoinRoomSchema> => payload);
export type JoinRoomPayload = z.infer<typeof joinRoomSchema>;
export const memberCommandSchema = z.union([
  z.strictObject({ role: z.enum(['moderator', 'member']) }),
  z.strictObject({ action: z.enum(['kick', 'ban', 'unban']) }),
]);
export type MemberCommand = z.infer<typeof memberCommandSchema>;
export interface RoomInvite { id: string; code: string; expiresAt: string }
export interface Person { userId: string; username: string; displayName: string; avatarUrl: string | null }
export interface CreateInviteResponse { ok: true; invite: RoomInvite }
export interface RevokeInviteResponse { ok: true }
export interface RoomAccessResponse { ok: true; invites: RoomInvite[]; moderators: Person[]; banned: Person[] }
export interface MemberCommandResponse {
  ok: true;
  member: { userId: string; role: 'member' | 'moderator'; status: 'active' | 'banned' | 'left' };
}
export const emptyBodySchema = z.object({});
const days = 'days must be a whole number from 1 to 90.';
export const metricsQuerySchema = z.object({
  days: z.coerce.number(days).int(days).min(1, days).max(90, days).default(7),
});
export const messagesQuerySchema = previewQuerySchema.extend({ before: z.guid('Invalid before.').optional() });
export const leaveRoomSchema = z.object({ sessionId: z.guid('Invalid sessionId.') });
export type LeaveRoomPayload = z.infer<typeof leaveRoomSchema>;

export const updateProfileSchema = z.object({
  ...names,
  bio: text('bio').optional(),
  headline: limited('headline', 150),
});
export type UpdateProfilePayload = z.infer<typeof updateProfileSchema>;

export type PomodoroStatus = 'running' | 'paused';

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
  maxCapacity: number;
  status: string;
  hostUserId: string | null;
  hostName: string;
  topic: string | null;
  state: RoomState;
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
  studyPresence?: StudyPresence;
}

export interface PomodoroState {
  roomId: string;
  cycleType: PomodoroCycleType;
  endsAt: number | null;
  status: PomodoroStatus;
  remainingMs: number | null;
}

export interface Mention { userId: string; username: string }
export const mentionIdsSchema = z.array(z.guid().toLowerCase()).max(10)
  .refine(ids => new Set(ids).size === ids.length).optional();
export const groupMessageSchema = z.strictObject({
  body: inputText().trim().min(1).max(4000), clientMessageId: z.guid().toLowerCase(), mentionIds: mentionIdsSchema,
});
export type GroupMessageInput = z.infer<typeof groupMessageSchema>;
export type GroupMessage = Pick<ChatMessage, 'id'|'body'|'createdAt'|'senderUserId'|'senderName'|'senderAvatarUrl'> & { groupId: string; mentions: Mention[] };
export interface GroupMessageResponse { ok: true; message: GroupMessage }
export interface GroupMessagesResponse { ok: true; messages: GroupMessage[]; hasMore: boolean }
export interface ChatMessage {
  mentions?: Mention[];
  questionId: string | null;
  id: string;
  body: string;
  messageType: string;
  createdAt: string;
  senderUserId: string | null;
  senderName: string | null;
  senderAvatarUrl: string | null;
  roomId?: string;
  sessionId?: string;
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
  messageType: 'text';
  roomId: string;
  roomTitle: string;
  senderName: string;
  reactionCount: number;
}

export interface TopicsResponse {
  ok: true;
  topics: { id: string; slug: string; name: string; category: string | null; levelHint: string | null }[];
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
  messagesSent: number;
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

export type Goal = { id: string; text: string; done: boolean };
export interface SessionSummary {
  questions: { total: number; answered: number };
  sessionId: string;
  startedAt: string;
  endedAt: string | null;
  room: { id: string; title: string; goalsDone: number; goalsTotal: number };
  me: { studyMinutes: number; focusMinutes: number; goals: Goal[] };
  participants: { userId: string; username: string; displayName: string; avatarUrl: string; focusMinutes: number }[];
}
export interface SessionSummaryResponse { ok: true; summary: SessionSummary; }

export interface ActivityFeedItem {
  id: string;
  activity_type: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  metadata: Record<string, unknown>;
  created_at: string;
  actor_name: string;
  actor_avatar: string | null;
}

export type EntryDecision = { allowed: boolean; code: import('./errors.ts').ErrorCode | null };
export interface RoomPreviewResponse {
  ok: true;
  roomId: string;
  join: EntryDecision;
  silent: EntryDecision;
  preview: Pick<Room, 'slug' | 'title' | 'description' | 'topic' | 'difficultyLevel' | 'roomType' |
    'visibility' | 'hostName' | 'maxCapacity' | 'participantCount' | 'state'> & {
    phase: import('./socket.ts').RoomPhase | null; timer: PomodoroState | null; serverTime: number;
    previewEnabled?: boolean;
  } | null;
}

export interface LastSessionRoom {
  state: RoomState;
  participantCount: number;
  join: EntryDecision;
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

export type SystemRole = 'user' | 'admin';
export type SessionUser = AuthUser & { role: SystemRole };
export interface AuthResponse { ok: boolean; accessToken: string; user: SessionUser; }
export interface MeResponse { ok: boolean; user: SessionUser; }
export interface LogoutResponse { ok: boolean; message: string; }
export interface RoomLobbyResponse { ok: boolean; publicRooms: Room[]; hasMore: boolean; history: Room[]; }

export interface HallRoomsResponse { ok: true; rooms: Room[]; }
export interface CreateRoomResponse { ok: boolean; room: Room; entry?: RoomEntry; }
export interface CloseRoomResponse { ok: boolean; roomId: string; message: string; }
export interface LeaveRoomResponse { ok: boolean; message: string; }
export interface KnowledgeFeedResponse { ok: boolean; feed: KnowledgeFeedItem[]; }
export interface LastSessionResponse { ok: boolean; room: LastSessionRoom | null; }
export interface SkillTreeResponse { ok: boolean; skills: SkillNode[]; }
export type OpenAchievement = Pick<UserAchievement, 'code' | 'name' | 'description' | 'rarity'>;
export interface UserAchievementsResponse { ok: boolean; achievements: UserAchievement[]; open: OpenAchievement[]; }
export interface DeskItem { key: string; name: string; emoji: string }
/** Always 6 places. */
export type Slots = (DeskItem | null)[];
export interface Desk {
  slots: Slots; isVisible: boolean;
  badgeItems: (DeskItem & { badgesNeeded: number; isMine: boolean })[];
  surprises: { on: boolean; oneIn: number; found: (DeskItem & { foundAt: string })[]; left: number };
}
export interface DeskResponse { ok: true; desk: Desk }
export const deskSchema = z.strictObject({
  slots: z.array(z.string().nullable()).length(6).optional(),
  isVisible: z.boolean().optional(),
  surprisesOn: z.boolean().optional(),
}).refine(value => Object.keys(value).length > 0);

const studyPlanItemId = z.uuidv4().refine(id => id === id.toLowerCase(), 'Use a lowercase item ID.');
const studyPlanItemSchema = z.strictObject({
  id: studyPlanItemId,
  text: z.string().refine(value => !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value), 'Use single-line item text without control characters.')
    .trim().refine(value => value.length >= 1 && value.length <= 160, 'Item text must be 1–160 UTF-16 units.'),
  done: z.boolean(),
});
export const studyPlanSchema = z.strictObject({
  version: z.int().nonnegative(),
  items: z.array(studyPlanItemSchema).max(30),
  currentId: studyPlanItemId.nullable(),
}).refine(({ items }) => new Set(items.map(item => item.id)).size === items.length, 'Item IDs must be distinct.')
  .refine(({ currentId, items }) => currentId === null || items.some(item => item.id === currentId && !item.done),
    { path: ['currentId'], message: 'The current item must be an unfinished item in the plan.' });
export const studyPlanResponseSchema = z.strictObject({ ok: z.literal(true), plan: studyPlanSchema });
export type StudyPlan = z.infer<typeof studyPlanSchema>;
export type StudyPlanResponse = z.infer<typeof studyPlanResponseSchema>;

export interface UserFeedResponse { ok: boolean; feed: ActivityFeedItem[]; }
export interface TrendingTopicsResponse { ok: boolean; topics: TrendingTopic[]; }

export interface RoomMessagesResponse {
  ok: true;
  messages: import('./socket.ts').RoomSnapshot['messages'];
  hasMore: boolean;
}

export interface JoinRoomResponse {
  ok: boolean;
  room: Room;
  sessionId: string | null;
  unlockedAchievement: UnlockedAchievement | null;
  messages: ChatMessage[];
  entry?: RoomEntry;
}

export interface UserProfileResponse {
  ok: boolean;
  user: UserProfile;
  stats: UserStats;
  achievements: UserAchievement[];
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

const studyLevel = z.enum(['beginner', 'intermediate', 'advanced']);
const zone = { timeZone: inputText().optional() };
export const onboardingSchema = z.union([
  z.strictObject({ skip: z.literal(true), ...zone }),
  z.strictObject({
    topicIds: z.array(z.guid().toLowerCase()).min(1).max(5).refine(ids => new Set(ids).size === ids.length),
    level: studyLevel, goal: inputText().refine(value => [...value].length <= 300).optional(), ...zone,
  }),
]);
export type OnboardingPayload = z.infer<typeof onboardingSchema>;
export interface OnboardingResponse {
  ok: true;
  onboarding: {
    done: boolean; topics: { id: string; name: string; slug: string }[];
    level: z.infer<typeof studyLevel> | null; goal: string | null; timeZone: string | null;
  };
}

export const deleteAccountSchema = z.object({ password: z.string().min(1) });
const noBoardTarget = { boardQuestionId: z.never().optional(), boardAnswerId: z.never().optional(), postId: z.never().optional() };
const roomReport = roomParamsSchema.extend({
  ...noBoardTarget,
  groupId: z.never().optional(),
  targetType: z.enum(['message', 'question', 'user']), targetId: z.guid().toLowerCase(),
  reason: inputText().trim().min(1).refine(value => [...value].length <= 500),
});
const targetReportSchema = z.union([roomReport.extend({ noteId: z.never().optional() }), roomReport.extend({
  noteId: z.never().optional(), roomId: z.never().optional(), groupId: z.guid().toLowerCase(),
  targetType: z.enum(['message','user']),
})]);
/** A public note is reported as it is shown: without its room, group or message. */
const noteReportSchema = z.object({
  ...noBoardTarget,
  noteId: z.guid().toLowerCase(), reason: roomReport.shape.reason, roomId: z.never().optional(),
  groupId: z.never().optional(), targetType: z.never().optional(), targetId: z.never().optional(),
});
const boardReportSchema = z.union([
  z.strictObject({ boardQuestionId: z.guid().toLowerCase(), reason: roomReport.shape.reason }),
  z.strictObject({ boardAnswerId: z.guid().toLowerCase(), reason: roomReport.shape.reason }),
]);
export type BoardReportPayload = z.infer<typeof boardReportSchema>;
const postReportSchema = z.strictObject({ postId: z.guid().toLowerCase(), reason: roomReport.shape.reason });
export type PostReportPayload = z.infer<typeof postReportSchema>;
export const reportSchema = z.union([targetReportSchema, noteReportSchema, boardReportSchema, postReportSchema]);
export type ReportPayload = z.infer<typeof targetReportSchema>;
export type NoteReportPayload = z.infer<typeof noteReportSchema>;
export interface ReportResponse { ok: true }
export interface RoomReportsResponse {
  ok: true;
  reports: (Omit<ReportPayload, 'roomId'|'groupId'|'noteId'|keyof typeof noBoardTarget> & {
    id: string; content: string | null; isAnonymous: boolean; reportedUser: Person | null; createdAt: string;
  })[];
}

const groupIcon = z.enum(['book', 'code', 'brain', 'rocket', 'flask', 'calculator', 'globe', 'leaf', 'music', 'puzzle', 'star', 'coffee']);
const groupColor = z.enum(['lilac', 'blue', 'green', 'amber', 'red', 'pink', 'teal', 'gray']);
export type GroupIcon = z.infer<typeof groupIcon>;
export type GroupColor = z.infer<typeof groupColor>;
export type GroupRole = 'owner' | 'moderator' | 'member';
export const createGroupSchema = z.object({
  name: inputText().trim().min(1).refine(value => [...value].length <= 60, 'name must be at most 60 characters.'),
  icon: groupIcon,
  color: groupColor,
});
export type CreateGroupPayload = z.infer<typeof createGroupSchema>;
export const updateGroupSchema = createGroupSchema.partial();
export const groupParamsSchema = z.object({ groupId: z.guid('Invalid groupId.').toLowerCase() });
export const groupMessageParamsSchema = groupParamsSchema.extend({ messageId: z.guid().toLowerCase() });
export const groupMemberParamsSchema = groupParamsSchema.extend({ userId: z.guid('Invalid userId.').toLowerCase() });
export const groupRoleSchema = z.object({ role: z.enum(['moderator', 'member']) });
export const groupOwnerSchema = z.object({ userId: z.guid('Invalid userId.').toLowerCase() });
export const groupInviteSchema = z.object({ username: inputText().min(1).max(50) });
export interface GroupBrief { id: string; name: string; icon: GroupIcon; color: GroupColor; memberCount: number }
export type GroupSummary = GroupBrief & { role: GroupRole };
export interface Group {
  id: string;
  name: string;
  icon: GroupIcon;
  color: GroupColor;
  timeZone: string;
  ownerUserId: string;
  maxMembers: number;
  members: (Person & { joinedAt: string; role: GroupRole })[];
  inviteLink: { code: string; expiresAt: string } | null;
  invitations: { person: Person; createdAt: string }[];
}
export interface GroupsResponse {
  ok: true;
  groups: GroupSummary[];
  invitations: { group: GroupBrief; invitedBy: Person | null; createdAt: string }[];
}
export interface GroupResponse { ok: true; group: Group }
export interface GroupPreviewResponse {
  ok: true;
  group: GroupBrief & { ownerName: string };
  isMember: boolean;
  isFull: boolean;
}
export interface GroupInviteLinkResponse { ok: true; inviteLink: { code: string; expiresAt: string } }

export interface GroupRoomResponse { ok: true; room: Room | null }
export interface GroupLastSessionResponse {
  ok: true;
  lastSession: {
    sessionId: string; startedAt: string; endedAt: string; goalsDone: number; goalsTotal: number;
    questions: { total: number; answered: number };
    participants: (Person & { focusMinutes: number })[];
    guestCount: number;
  } | null;
}
export interface GroupStreakResponse { ok: true; streak: { weeks: number; thisWeek: boolean; timeZone: string } }
const reportStatus = z.enum(['open','resolved','dismissed']);
const before = z.guid().toLowerCase().optional();
export const adminReportsQuerySchema = z.strictObject({ status: reportStatus.default('open'), before });
export const adminActionsQuerySchema = z.strictObject({ before });
export const adminUsersQuerySchema = z.union([
  z.strictObject({ q: inputText().trim().min(1).max(50) }),
  z.strictObject({ role: z.literal('admin') }),
  z.strictObject({ suspended: z.literal('true') }),
]);
export const adminRoomsQuerySchema = z.strictObject({
  q: inputText().trim().min(1).max(100).optional(),
  status: z.enum(['active','closed']).default('active'),
  page: z.union([z.number(),inputText().regex(/^\d+$/).transform(Number)]).pipe(z.number().int().min(1).max(100)).default(1),
});
export const adminHandleSchema = z.strictObject({ status: reportStatus.exclude(['open']), note: roomReport.shape.reason });
export const adminReasonSchema = z.strictObject({ reason: roomReport.shape.reason });
export const adminSuspensionSchema = adminReasonSchema.extend({
  until: z.iso.datetime({ offset: true }).nullable(),
  reportId: z.guid().toLowerCase().optional(),
});
export type AdminSuspension = z.infer<typeof adminSuspensionSchema>;
export const adminContentSchema = adminReasonSchema.extend({ hidden: z.boolean() });
export const adminRoleSchema = adminReasonSchema.extend({ role: z.enum(['user','admin']) });
export const reportParamsSchema = z.object({ reportId: z.guid().toLowerCase() });
export const userParamsSchema = z.object({ userId: z.guid().toLowerCase() });
export type AdminReportsQuery = z.infer<typeof adminReportsQuerySchema>;
export type AdminRoomsQuery = z.infer<typeof adminRoomsQuerySchema>;
export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;
export type AdminHandle = z.infer<typeof adminHandleSchema>;
export type BoardTarget = 'board_question' | 'board_answer';
export type AdminReport = Omit<RoomReportsResponse['reports'][number], 'targetType'> & {
  targetType: ReportPayload['targetType'] | BoardTarget | 'post';
  status: AdminReportsQuery['status'];
  contentState: 'visible' | 'hidden' | 'gone' | null;
  group: { id: string; name: string } | null;
  room: Pick<Room,'id'|'slug'|'title'|'visibility'|'status'> | null;
  handledBy: Person | null;
  handledAt: string | null;
  note: string | null;
};
export interface AdminUser { person: Person; role: SystemRole; createdAt: string; suspension: { until: string | null } | null }
export interface AdminAction {
  id: string; action: 'role.grant'|'role.revoke'|'report.resolve'|'report.dismiss'|'content.hide'|'content.restore'|'room.close'|'user.suspend'|'user.lift'|'room.enter';
  actor: Person | null; targetType: 'user'|'room'|'report'|'message'|'question'|'post'|BoardTarget; targetId: string | null;
  targetUser: Person | null; reportId: string | null; reason: string; createdAt: string; expiresAt: string | null;
}
export type NotificationType = 'mention' | 'question_answered' | 'answer_accepted' | 'group_session_started' | 'group_invited'
  | 'note_public_asked' | 'board_question_answered';
export const notificationsQuerySchema = z.object({ before: z.guid().toLowerCase().optional() });
export const readNotificationsSchema = z.union([
  z.strictObject({ ids: z.array(z.guid().toLowerCase()).min(1).max(100) }),
  z.strictObject({ all: z.literal(true) }),
]);
export const notificationSettingsSchema = z.strictObject({
  mention: z.boolean(), question_answered: z.boolean(), answer_accepted: z.boolean(),
  group_session_started: z.boolean(), group_invited: z.boolean(), note_public_asked: z.boolean(), board_question_answered: z.boolean(),
}).partial();
/** It never holds text of a message. */
export interface Notification {
  id: string;
  type: NotificationType;
  createdAt: string;
  isRead: boolean;
  actor: Person | null;
  room: { id: string; slug: string; title: string } | null;
  group: { id: string; name: string; icon: GroupIcon; color: GroupColor } | null;
  messageId: string | null;
  questionId: string | null;
  noteId: string | null;
  boardQuestionId: string | null;
}
export interface NotificationsResponse { ok: true; notifications: Notification[]; hasMore: boolean; unread: number }
export interface ReadNotificationsResponse { ok: true; unread: number }
export interface NotificationSettingsResponse { ok: true; settings: Record<NotificationType, boolean> }

export const createShareSchema = z.strictObject({
  showName: z.boolean(),
  badges: z.array(z.string()).refine((codes) => new Set(codes).size === codes.length, 'Badges must not repeat.'),
  studyMinutes: z.boolean(),
  focusMinutes: z.boolean(),
  streakDays: z.boolean(),
}).refine((b) => b.badges.length || b.studyMinutes || b.focusMinutes || b.streakDays,
  'Tick at least one badge or number.');
export type CreateSharePayload = z.infer<typeof createShareSchema>;
const shareNumber = z.number().int().nullable();
export const shareSchema = z.strictObject({
  name: z.string().nullable(),
  badges: z.array(z.strictObject({ name: z.string(), description: z.string(), rarity: z.string() })),
  studyMinutes: shareNumber,
  focusMinutes: shareNumber,
  streakDays: shareNumber,
  asOf: z.string().regex(/^\d{4}-\d\d-\d\d$/),
});
export type Share = z.infer<typeof shareSchema>;
export interface ShareLink { code: string; createdAt: string; share: Share; }

export const weeklyGoalSchema = z.object({ minutes: z.number().int().min(30).max(2400).nullable() });
export const challengeCodeSchema = z.object({ code: inputText().min(1).max(100) });
export interface GroupWeek { startsAt: string; endsAt: string; timeZone: string; minutes: number; goalMinutes: number | null }
export interface GroupChallenge {
  startsAt: string;
  endsAt: string;
  state: 'running' | 'ended' | 'stopped';
  /** Both `minutes` are as of this moment. */
  asOf: string;
  us: { minutes: number };
  them: { name: string; icon: GroupIcon; color: GroupColor; minutes: number };
  ourMinutesNow: number | null;
  outcome: 'won' | 'lost' | 'tie' | null;
}
export interface ChallengeLink { code: string; expiresAt: string }
export interface GroupWeekResponse { ok: true; week: GroupWeek }
export interface GroupChallengeResponse { ok: true; challenge: GroupChallenge | null; link: ChallengeLink | null }

const noteShare = z.enum(['private', 'group']);
export const pinNoteSchema = z.object({ messageId: z.guid().toLowerCase(), share: noteShare.default('private') });
export type PinNotePayload = z.infer<typeof pinNoteSchema>;
export const updateNoteSchema = z.union([z.strictObject({ share: noteShare }), z.strictObject({ public: z.boolean() })]);
export type UpdateNotePayload = z.infer<typeof updateNoteSchema>;
export const noteConsentSchema = z.object({ agree: z.boolean(), postVersion: z.number().int().optional() });
export const noteParamsSchema = z.object({ noteId: z.guid('Invalid noteId.').toLowerCase() });
export const notesQuerySchema = z.object({ before: z.guid().toLowerCase().optional() });
export type NoteStatus = 'none' | 'asked' | 'agreed' | 'declined';
export interface Contributor { userId: string | null; displayName: string; avatarUrl: string | null }
export interface PublicNote {
  id: string; body: string; saidAt: string; contributor: Contributor; pinnedBy: Person;
}
/** Who asked the question of an answer is never part of it. */
export type Note = PublicNote & {
  createdAt: string;
  question: { body: string } | null;
  group: { id: string; name: string } | null;
  share: z.infer<typeof noteShare>;
  publicStatus: NoteStatus;
  post: { id: string; title: string } | null;
};
export interface NoteResponse { ok: true; note: Note }
export interface NotesResponse { ok: true; notes: Note[]; hasMore: boolean }
export interface PublicNotesResponse { ok: true; notes: PublicNote[]; hasMore: boolean }
export interface NotesAboutMeResponse {
  ok: true;
  notes: {
    id: string; body: string; saidAt: string; pinnedBy: Person; publicStatus: Exclude<NoteStatus, 'none'>;
    post: { id: string; title: string; version: number } | null;
  }[];
}
export interface NoteConsentResponse { ok: true; publicStatus: 'agreed' | 'declined' }

export const activityKinds = ['sessions', 'goals', 'achievements', 'notes'] as const;
export type ActivityKind = typeof activityKinds[number];
export type Sharing = Record<ActivityKind, boolean>;
export const sharingSchema = z.partialRecord(z.enum(activityKinds), z.boolean())
  .refine(value => Object.keys(value).length > 0);
export const socialQuerySchema = z.strictObject({
  before: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z_[a-f0-9]{32}$/)
    .refine(value => z.iso.datetime({ precision: 6 }).safeParse(value.split('_')[0]).success && !value.startsWith('0000')).optional(),
});
export interface SocialProfile {
  person: Person; isMe: boolean; isFollowing: boolean; followsMe: boolean; canFollow: boolean;
  isRemoved: boolean; counts: { followers: number; following: number } | null; desk: Slots | null;
}
export interface FollowEntry { person: Person; since: string }
export type FeedItem = { id: string; at: string; person: Person } & (
  | { kind: 'sessions'; studyMinutes: number; focusMinutes: number; topic: { id: string; name: string } | null }
  | { kind: 'goals'; count: number }
  | { kind: 'achievements'; code: string; name: string; rarity: string }
  | { kind: 'notes'; note: PublicNote; post: null }
  | { kind: 'notes'; note: null; post: PostCard }
);
export interface SharingResponse { ok: true; sharing: Sharing }
export interface SocialProfileResponse { ok: true; profile: SocialProfile }
export interface FollowListResponse { ok: true; people: FollowEntry[]; nextCursor: string | null }
export interface SocialFeedResponse { ok: true; items: FeedItem[]; nextCursor: string | null }

export type StudyLevel = z.infer<typeof studyLevel>;
export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';
export interface Buddy {
  person: Person;
  topics: { id: string; name: string }[];
  level: StudyLevel | null;
  dayPart: DayPart | null;
}
export interface Buddies {
  on: boolean;
  reason: 'off' | 'not_sharing' | 'no_topics' | 'none' | null;
  people: Buddy[];
  nextAt: string | null;
}
export const buddySwitchSchema = z.strictObject({ on: z.boolean() });
export interface BuddiesResponse { ok: true; buddies: Buddies }
export interface BuddySwitchResponse { ok: true; on: boolean }

export const boardParamsSchema = z.object({ id: z.guid().toLowerCase() });
const boardText = (max: number) => inputText().trim().min(1).refine(value => [...value].length <= max);
export const boardPublishSchema = z.strictObject({
  questionId: z.guid().toLowerCase(), topicId: z.guid().toLowerCase(), body: boardText(1000),
});
export const boardAnswerSchema = z.strictObject({ body: boardText(4000) });
export const boardAcceptSchema = z.strictObject({ answerId: z.guid().toLowerCase() });
export const boardQuerySchema = socialQuerySchema.extend({
  topicId: z.guid().toLowerCase().optional(), unanswered: z.literal('true').optional(), mine: z.literal('true').optional(),
});
export type BoardQuery = z.infer<typeof boardQuerySchema>;
export type BoardPublish = z.infer<typeof boardPublishSchema>;
export interface BoardAnswer {
  id: string; body: string; author: Contributor; createdAt: string; isAccepted: boolean; isMine: boolean; isCovered: boolean;
}
export interface BoardQuestion {
  id: string; body: string; topic: { id: string; name: string }; isAnonymous: boolean; author: Contributor | null;
  publishedAt: string; answerCount: number; acceptedAnswer: BoardAnswer | null; isMine: boolean; isCovered: boolean;
}
export interface PublishableQuestion {
  questionId: string; body: string; isAnonymous: boolean; askedAt: string; answerCount: number;
  topic: BoardQuestion['topic'] | null; room: Pick<Room,'id'|'slug'|'title'> | null;
}
export interface BoardQuestionsResponse { ok: true; questions: BoardQuestion[]; nextCursor: string | null }
export interface BoardDetailResponse { ok: true; question: BoardQuestion; answers: BoardAnswer[]; nextCursor: string | null }

const postNotes = z.array(z.guid().toLowerCase()).min(1).max(10).refine(ids => new Set(ids).size === ids.length);
export const createPostSchema = z.strictObject({ title: boardText(120), body: boardText(10000), noteIds: postNotes });
export const updatePostSchema = createPostSchema.partial().refine(value => Object.keys(value).length > 0);
export const postsQuerySchema = socialQuerySchema.extend({ mine: z.literal('true').optional() });
export type CreatePostPayload = z.infer<typeof createPostSchema>;
export type UpdatePostPayload = z.infer<typeof updatePostSchema>;
export type PostsQuery = z.infer<typeof postsQuerySchema>;
export interface PostCard {
  id: string; title: string; excerpt: string; author: Person; publishedAt: string; editedAt: string | null;
  helpfulCount: number; isCovered: boolean;
}
export type Post = Omit<PostCard, 'excerpt'> & {
  body: string; version: number; quotes: PublicNote[]; notes: Note[] | null; isMarked: boolean; canMark: boolean;
};
export interface PostResponse { ok: true; post: Post }
export interface PostsResponse { ok: true; posts: PostCard[]; nextCursor: string | null }
export interface NotablePostsResponse { ok: true; posts: PostCard[] }
export type PostMarkResponse =
  | { ok: true; isMarked: true; isCounted: boolean; helpfulCount: number }
  | { ok: true; isMarked: false; helpfulCount: number };
export const rankingSwitchSchema = z.strictObject({ on: z.boolean() });
export interface Ranking {
  on: boolean;
  week: { startsAt: string; endsAt: string };
  me: { minutes: number; place: 1 | 2 | 3 | null } | null;
  top: { person: Person; isMe: boolean; minutes: number; place: 1 | 2 | 3 }[];
}
export interface RankingResponse { ok: true; ranking: Ranking }
export interface RankingSwitchResponse { ok: true; on: boolean }
