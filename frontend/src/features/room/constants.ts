import type { PomodoroCycleType, ReactionType, RoomPhase } from '@nexus/contracts';
import type { StudyAvailability } from './types';

export const rtcConfig: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export const PHASES: RoomPhase[] = ['PROBLEM', 'DISCUSSION', 'SOLUTION', 'SUMMARY'];

export const PHASE_NAMES: Record<RoomPhase, string> = {
  PROBLEM: 'Problem',
  DISCUSSION: 'Discussion',
  SOLUTION: 'Solution',
  SUMMARY: 'Summary',
};

export const LOCKED_CHAT_TEXT = 'Chat opens in the next phase or in a break.';
export const BREAK_OPEN_TEXT = 'Break. Chat is open.';

// A display choice of the client, not a privacy barrier: the server does not enforce it.
export const VIEWERS_SEE_VIDEO: boolean = true;

export const PHASE_COLORS: Record<RoomPhase, string> = {
  PROBLEM: 'bg-warning-tint text-phase-problem',
  DISCUSSION: 'bg-info-tint text-phase-discussion',
  SUMMARY: 'bg-info-tint text-phase-discussion',
  SOLUTION: 'bg-success-tint text-phase-solution',
};

export const PHASE_DESCRIPTIONS: Record<RoomPhase, string> = {
  PROBLEM: `Read the problem on your own. ${LOCKED_CHAT_TEXT}`,
  DISCUSSION: 'Chat is open. Share ideas and questions.',
  SOLUTION: 'Compare your solutions.',
  SUMMARY: 'Wrap up and tick off your goals.',
};

export type AvailabilityBadgeVariant = 'primary' | 'success' | 'danger' | 'accent' | 'neutral';

export const AVAILABILITY_ORDER: readonly StudyAvailability[] = [
  'focusing',
  'available',
  'need_help',
  'away',
  'break',
];

export const GROUP_STATUS_SUMMARY_ORDER: readonly StudyAvailability[] = [
  'need_help',
  'focusing',
  'available',
  'break',
  'away',
];

export const AVAILABILITY_CONFIG: Record<
  StudyAvailability,
  { label: string; variant: AvailabilityBadgeVariant }
> = {
  focusing: { label: 'Focusing', variant: 'primary' },
  available: { label: 'Available', variant: 'success' },
  need_help: { label: 'Need help', variant: 'danger' },
  break: { label: 'Taking a break', variant: 'accent' },
  away: { label: 'Away', variant: 'neutral' },
};

export const ACTIVITY_PRESETS = [
  'Reading',
  'Practicing',
  'Memorizing',
  'Writing',
  'Listening',
  'Researching',
  'Coding',
] as const;

export const ACTIVITY_MAX_LENGTH = 80;
export const ACTIVITY_VISIBILITY_NOTE = 'Optional. Visible to everyone in this room.';

export const CHAT_CONTEXTS: ReadonlyArray<{ emoji: string; label: string }> = [
  { emoji: '💬', label: 'Chat' },
  { emoji: '❓', label: 'Question' },
  { emoji: '💡', label: 'Insight' },
  { emoji: '🆘', label: 'Help' },
];

export const CHAT_REACTION_OPTIONS: ReadonlyArray<ReactionType> = ['👍', '🤯', '❓'];

export const POMODORO_PRESETS: ReadonlyArray<readonly [PomodoroCycleType, number, string]> = [
  ['focus', 25, 'Focus (25m)'],
  ['short_break', 5, 'Short break (5m)'],
  ['long_break', 15, 'Long break (15m)'],
  ['focus', 50, 'Study sprint (50m)'],
  ['focus', 90, 'Exam sprint (90m)'],
];
