import type {
  CallRoomSummary,
  CallTileParticipant,
  CallTimerView,
  CallWatcherEntry,
} from '../../../src/features/room/components/call';

export const SAMPLE_ROOM: CallRoomSummary = {
  title: 'English Club',
  onlineCount: 4,
  maxCapacity: 6,
  topic: 'Languages',
};

export const SAMPLE_LONG_ROOM: CallRoomSummary = {
  title: 'Comparative Linguistics & Distributed Academic Writing Seminar Room',
  onlineCount: 6,
  maxCapacity: 12,
  topic: 'Applied Phonetics & Academic Reading',
};

export const SAMPLE_TIMER: CallTimerView = {
  formattedTime: '24:38',
  cycleLabel: 'Focus',
  phaseLabel: 'Problem',
  kind: 'focus',
  paused: false,
  progress: 0.42,
};

export const SAMPLE_PARTICIPANTS: readonly CallTileParticipant[] = [
  {
    userId: 'u-minh',
    displayName: 'Minh',
    avatarUrl: null,
    isMicOn: false,
    isCameraOn: false,
    connected: true,
  },
  {
    userId: 'u-linh',
    displayName: 'Linh',
    avatarUrl: null,
    isMicOn: false,
    isCameraOn: false,
    connected: true,
  },
  {
    userId: 'u-mai',
    displayName: 'Mai',
    avatarUrl: null,
    isMicOn: false,
    isCameraOn: false,
    connected: true,
  },
  {
    userId: 'u-you',
    displayName: 'You',
    avatarUrl: null,
    isSelf: true,
    isMicOn: false,
    isCameraOn: false,
    connected: true,
  },
];

export const SAMPLE_LONG_NAME_PARTICIPANTS: readonly CallTileParticipant[] = [
  {
    userId: 'u-long-1',
    displayName: 'Alexandria-Montgomery-Fitzwilliam-the-Third',
    avatarUrl: null,
    isMicOn: true,
    isCameraOn: false,
    connected: true,
  },
  {
    userId: 'u-long-2',
    displayName: 'Nguyen Tran Hoang Khanh Phuong Vy',
    avatarUrl: null,
    isMicOn: false,
    isCameraOn: false,
    connected: true,
  },
  {
    userId: 'u-long-3',
    displayName: 'Bartholomew-Christopherson-Vanderbilt',
    avatarUrl: null,
    isMicOn: false,
    isCameraOn: false,
    connected: true,
  },
  {
    userId: 'u-long-4',
    displayName: 'Maximilian Konstantinos Papadopoulos',
    avatarUrl: null,
    isMicOn: true,
    isCameraOn: false,
    connected: true,
  },
  {
    userId: 'u-long-5',
    displayName: 'Sri Venkata Narasimha Subramanyam',
    avatarUrl: null,
    isMicOn: false,
    isCameraOn: false,
    connected: true,
  },
  {
    userId: 'u-you',
    displayName: 'You',
    avatarUrl: null,
    isSelf: true,
    isMicOn: false,
    isCameraOn: false,
    connected: true,
  },
];

export const SAMPLE_WATCHERS: readonly CallWatcherEntry[] = [
  { userId: 'w-an', displayName: 'An' },
  { userId: 'w-khanh', displayName: 'Khanh' },
];
