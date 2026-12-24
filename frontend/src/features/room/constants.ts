import type {
  ParticipantStatus,
  PomodoroCycleType,
  ReactionType,
  RoomPhase,
} from '@nexus/contracts';
import type { CreateRoomFormState } from './types';

export const initialCreateForm: CreateRoomFormState = {
  title: '',
  topic: '',
  description: '',
};

export const rtcConfig: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export const PHASES: RoomPhase[] = ['PROBLEM', 'DISCUSSION', 'SOLUTION'];

export const PHASE_COLORS: Record<RoomPhase, string> = {
  PROBLEM: 'bg-warning-tint text-phase-problem',
  DISCUSSION: 'bg-info-tint text-phase-discussion',
  SUMMARY: 'bg-info-tint text-phase-discussion',
  SOLUTION: 'bg-success-tint text-phase-solution',
};

export const PHASE_DESCRIPTIONS: Record<RoomPhase, string> = {
  PROBLEM: 'Read the problem carefully before discussing.',
  DISCUSSION: 'Chat and reactions are now open.',
  SUMMARY: 'Review what you learned together.',
  SOLUTION: 'Submit your answers and vote on approaches.',
};

export const STATUS_CONFIG: Record<
  ParticipantStatus,
  { icon: string; label: string; variant: 'accent' | 'neutral' | 'danger' }
> = {
  coding: {
    icon: '⌨',
    label: 'Coding',
    variant: 'accent',
  },
  reading: {
    icon: '📖',
    label: 'Reading',
    variant: 'neutral',
  },
  stuck: {
    icon: '🆘',
    label: 'Stuck',
    variant: 'danger',
  },
};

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
];
