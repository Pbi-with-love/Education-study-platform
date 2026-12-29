import type { AckResult } from './errors.ts';
import { inputText } from './text.ts';
import { z } from 'zod';
import { mentionIdsSchema, type GroupMessage, type Notification } from './http.ts';
import type { Goal, ChatMessage, Participant, PomodoroState, UnlockedAchievement } from './http.ts';

const status = z.enum(['coding', 'reading', 'stuck']);
const studyPresenceSchema = z.object({
  availability: z.enum(['focusing', 'available', 'need_help', 'break', 'away']),
  activity: z.string().refine(value => !/\p{Cc}/u.test(value), 'Invalid activity.')
    .trim().min(1).refine(value => value.length <= 80, 'Activity is too long.').optional(),
});
const phase = z.enum(['PROBLEM', 'DISCUSSION', 'SOLUTION', 'SUMMARY']);
const cycleType = z.enum(['focus', 'short_break', 'long_break']);
const reaction = z.enum(['👍', '🤯', '❓', '🔥', '💯']);

export type ParticipantStatus = z.infer<typeof status>;
export type StudyPresence = z.infer<typeof studyPresenceSchema>;
export type RoomPhase = z.infer<typeof phase>;
export type PomodoroCycleType = z.infer<typeof cycleType>;
export type ReactionType = z.infer<typeof reaction>;

const id = z.guid();
const room = z.object({ roomId: id.toLowerCase() });
const media = { isMicOn: z.boolean(), isCameraOn: z.boolean() };
const reactionEvent = room.extend({ messageId: id, reaction });
const signal = room.extend({ targetSocketId: inputText().min(1).max(64) });
const description = z.object({
  type: z.enum(['offer', 'answer', 'pranswer', 'rollback']),
  sdp: inputText().optional(),
});
const candidate = z.object({
  candidate: inputText().optional(),
  sdpMid: inputText().nullish(),
  sdpMLineIndex: z.number().nullish(),
  usernameFragment: inputText().nullish(),
});
const descriptionEvent = signal.extend({ description });
const candidateEvent = signal.extend({ candidate });

const goal = z.object({
  id: id.toLowerCase().optional(),
  text: inputText().trim().min(1).refine(text => [...text].length <= 200),
});
export type GoalInput = z.infer<typeof goal>;

export const clientEventSchemas = {
  'message:delete': room.extend({ messageId: id.toLowerCase() }),
  'question:delete': room.extend({ questionId: id.toLowerCase() }),
  'question:ask': room.extend({ body: inputText().trim().min(1).max(1000), isAnonymous: z.boolean() }),
  'question:vote': room.extend({ questionId: id.toLowerCase(), vote: z.boolean() }),
  'question:accept': room.extend({ questionId: id.toLowerCase(), messageId: id.toLowerCase() }),
  'goal:set': room.extend({
    goals: z.array(goal).min(1).max(3).refine(list => {
      const ids = list.flatMap(item => item.id ?? []);
      return ids.length === new Set(ids).size;
    }),
  }),
  'goal:toggle': room.extend({ goalId: id.toLowerCase(), done: z.boolean() }),
  'room:join': room.extend({
    sessionId: id.optional(),
    inviteCode: inputText().max(64).optional(),
    mediaState: z.object({ ...media, isScreenSharing: z.boolean() }).partial().optional(),
    status: status.optional(),
    studyPresence: studyPresenceSchema.optional(),
    lurk: z.boolean().optional(),
  }),
  'room:leave': room.extend({ sessionId: id.nullish() }),
  'room:close': room,
  'room:preview:set': z.strictObject({
    ...room.shape,
    requestId: z.uuid().toLowerCase()
      .refine(value => value !== 'ffffffff-ffff-ffff-ffff-ffffffffffff' && value !== '00000000-0000-0000-0000-000000000000'),
    enabled: z.boolean(),
  }),
  'room:phase:set': room.extend({ phase }),
  'participant:status': room.extend({ status, studyPresence: studyPresenceSchema.optional() }),
  'participant:media': room.extend(media),
  'participant:screen-share': room.extend({ isScreenSharing: z.boolean() }),
  'chat:send': room.extend({
    sessionId: id,
    body: inputText().trim().min(1).max(4000),
    questionId: id.toLowerCase().optional(),
    clientMessageId: id.optional(),
    mentionIds: mentionIdsSchema,
  }),
  'reaction:send': reactionEvent,
  'reaction:remove': reactionEvent,
  'pomodoro:start': room.extend({
    sessionId: id.nullish(),
    cycleType: cycleType.optional(),
    durationMinutes: z.number().positive().max(180).optional(),
  }),
  'pomodoro:pause': room,
  'pomodoro:resume': room,
  'pomodoro:cancel': room,
  'webrtc:offer': descriptionEvent,
  'webrtc:answer': descriptionEvent,
  'webrtc:ice-candidate': candidateEvent,
  'screen-share:offer': descriptionEvent,
  'screen-share:answer': descriptionEvent,
  'screen-share:ice-candidate': candidateEvent,
};

export type ClientToServerEvents = {
  [K in keyof typeof clientEventSchemas]: (
    payload: z.input<typeof clientEventSchemas[K]>,
    ack?: (result: AckResult<K extends 'room:join' ? RoomSnapshot : K extends 'room:preview:set' ? PreviewState : unknown>) => void,
  ) => void;
};

type Source = { roomId: string; sourceSocketId: string };
type DescriptionEvent = (payload: Source & { description: z.infer<typeof description> }) => void;
type CandidateEvent = (payload: Source & { candidate: z.infer<typeof candidate> }) => void;

export type LiveParticipant = Omit<Participant, 'socketId'> & {
  role: 'host' | 'moderator' | 'member';
  connected: boolean;
  socketId: string | null;
};

export interface Question {
  id: string;
  body: string;
  isAnonymous: boolean;
  author: { userId: string; displayName: string; avatarUrl: string } | null;
  createdAt: string;
  voteCount: number;
  answerCount: number;
  acceptedAnswer: {
    messageId: string; body: string; createdAt: string;
    senderUserId: string | null; senderName: string; senderAvatarUrl: string | null;
  } | null;
}
export interface MyQuestions { askedIds: string[]; votedIds: string[] }

export interface PreviewState {
  enabled: boolean;
  revision: number;
  pending: boolean;
}
export interface RoomSnapshot {
  questions: Question[];
  myQuestions: MyQuestions;
  goals: { userId: string; goals: Goal[] }[];
  controllerUserId: string | null;
  roomId: string;
  sessionId: string | null;
  isLurker: boolean;
  phase: RoomPhase | null;
  timer: PomodoroState | null;
  participants: LiveParticipant[];
  viewerCount: number;
  previewEnabled: boolean;
  previewRevision: number;
  previewPending: boolean;
  messages: (ChatMessage & {
    reactions: { reaction: string; userId: string; username: string }[];
  })[];
  serverTime: number;
  groupId: string | null;
}

/** `chat:new`, and the ack data of `chat:send`. */
export type NewChatMessage = ChatMessage & {
  roomId: string;
  sessionId: string;
  messageType: 'text';
  clientMessageId: string | null;
};

export interface ServerToClientEvents {
  'message:deleted': (payload: { roomId: string; messageId: string }) => void;
  'question:deleted': (payload: { roomId: string; questionId: string }) => void;
  'question:updated': (payload: { roomId: string; question: Question }) => void;
  'question:mine': (payload: { roomId: string } & MyQuestions) => void;
  'goal:updated': (payload: { roomId: string; userId: string; goals: Goal[] }) => void;
  'session:ended': (payload: { roomId: string; sessionId: string }) => void;
  'achievement:unlocked': (payload: UnlockedAchievement) => void;
  'notification:new': (payload: { notification: Notification; unread: number }) => void;
  'notification:read': (payload: { unread: number }) => void;
  'group:message': (payload: { groupId: string; message: GroupMessage; clientMessageId: string }) => void;
  'group:message:deleted': (payload: { groupId: string; messageId: string }) => void;
  'group:changed': (payload: { groupId: string }) => void;
  'room:controller': (payload: { roomId: string; controllerUserId: string | null }) => void;
  'room:snapshot': (payload: RoomSnapshot) => void;
  'participant:joined': (payload: { roomId: string; participant: LiveParticipant }) => void;
  'participant:updated': (payload: { roomId: string; participant: LiveParticipant }) => void;
  'participant:left': (payload: { roomId: string; userId: string }) => void;
  'room:viewers': (payload: { roomId: string; count: number }) => void;
  'room:preview': (payload: { roomId: string } & PreviewState) => void;
  'room:watch-ended': (payload: { roomId: string }) => void;
  'room:watchers': (payload: { roomId: string; revision: number;
    watchers: { userId: string; displayName: string }[] }) => void;
  'member:removed': (payload: { roomId: string; userId: string; reason: 'kicked' | 'banned' | 'left_group' }) => void;
  'room:joined': (payload: {
    roomId: string;
    sessionId: string;
    participants: Participant[];
    selfSocketId: string;
    phase: RoomPhase | null;
    pomodoroState: PomodoroState | null;
    isLurker: boolean;
  }) => void;
  'room:user-joined': (payload: { roomId: string; participant: Participant }) => void;
  'room:presence': (payload: { roomId: string; participants: Participant[] }) => void;
  'room:user-left': (payload: { roomId: string; socketId: string }) => void;
  'room:phase:changed': (payload: { roomId: string; phase: RoomPhase }) => void;
  'room:authors-cleared': (payload: { roomId: string; messageIds: string[] }) => void;
  'participant:status': (payload: {
    roomId: string;
    socketId: string;
    userId: string;
    status: ParticipantStatus;
  }) => void;
  'participant:media': (payload: { roomId: string; participant: Participant }) => void;
  'participant:screen-share': (payload: { roomId: string; participant: Participant }) => void;
  'chat:new': (payload: NewChatMessage) => void;
  'reaction:new': (payload: {
    roomId: string;
    messageId: string;
    reaction: ReactionType;
    userId: string;
    username: string;
  }) => void;
  'reaction:removed': (payload: {
    roomId: string;
    messageId: string;
    reaction: ReactionType;
    userId: string;
  }) => void;
  'pomodoro:sync': (payload: PomodoroState) => void;
  'pomodoro:ended': (payload: { roomId: string; cycleType?: PomodoroCycleType }) => void;
  'room:closed': (payload: {
    roomId: string;
    closedByUserId: string | null;
    message: string;
  }) => void;
  'room:close:error': (payload: { roomId: string; message: string }) => void;
  'webrtc:offer': DescriptionEvent;
  'webrtc:answer': DescriptionEvent;
  'webrtc:ice-candidate': CandidateEvent;
  'screen-share:offer': DescriptionEvent;
  'screen-share:answer': DescriptionEvent;
  'screen-share:ice-candidate': CandidateEvent;
}
