import type {
  ParticipantStatus,
  PomodoroCycleType,
  ReactionType,
  RoomPhase,
} from '@nexus/contracts';
import type { CreateRoomFormState, QuizQuestion } from './types';

export const initialCreateForm: CreateRoomFormState = {
  title: '',
  topic: '',
  description: '',
};

export const QUIZ_QUESTIONS: QuizQuestion[] = [
  {
    q: 'What was the most important concept discussed today?',
    options: ['Time Complexity', 'Space Complexity', 'Algorithm Design', 'Data Structures'],
  },
  {
    q: 'Rate your confidence level after this session:',
    options: ['Much more confident', 'Slightly better', 'Still confused', 'Need more practice'],
  },
  {
    q: 'What will you practice next?',
    options: ['More problems', 'Read theory', 'Try implementation', 'Review notes'],
  },
];

export const rtcConfig: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export const PHASES: RoomPhase[] = ['PROBLEM', 'DISCUSSION', 'SOLUTION'];

export const PHASE_COLORS: Record<RoomPhase, string> = {
  PROBLEM: 'bg-warning-tint text-phase-problem',
  DISCUSSION: 'bg-info-tint text-phase-discussion',
  SOLUTION: 'bg-success-tint text-phase-solution',
};

export const PHASE_DESCRIPTIONS: Record<RoomPhase, string> = {
  PROBLEM: 'Read the problem carefully before discussing.',
  DISCUSSION: 'Chat and reactions are now open.',
  SOLUTION: 'Submit your answers and vote on approaches.',
};

export const STATUS_CONFIG: Record<ParticipantStatus, { icon: string; label: string; cls: string }> = {
  coding: {
    icon: '⌨',
    label: 'Coding',
    cls: 'bg-accent-tint text-accent',
  },
  reading: {
    icon: '📖',
    label: 'Reading',
    cls: 'bg-surface-3 text-fg-muted',
  },
  stuck: {
    icon: '🆘',
    label: 'Stuck',
    cls: 'bg-danger-tint text-danger',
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

export const PRIVATE_AI_SUGGESTIONS: ReadonlyArray<string> = [
  'Explain this concept to me',
  'Help me debug my code',
  'What should I study next?',
];
