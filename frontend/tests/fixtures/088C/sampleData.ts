import type {
  HallActionState,
  HallCurrentSession,
  HallDiscoveryState,
  HallFriendItem,
  HallPreviewState,
  HallTableItem,
  HallTablePreview,
} from '../../../src/features/hall-overlay';

export type FixtureScenario =
  | 'default'
  | 'full'
  | 'last_seat'
  | 'closed'
  | 'denied'
  | 'unavailable'
  | 'in_progress'
  | 'host_viewers'
  | 'member_viewers'
  | 'long_names'
  | 'seated'
  | 'empty'
  | 'pending'
  | 'error'
  | 'stale_search';

export const SYNTHETIC_TABLES: readonly HallTableItem[] = [
  {
    roomId: 'room-english-club',
    title: 'English Club',
    subject: 'Languages',
    description: 'Academic reading and vocabulary practice.',
    onlineCount: 3,
    maxCapacity: 6,
    phase: 'focus',
    remainingText: '24:38 left',
    hostName: 'Minh',
    visibility: 'public',
    anchor: { xPct: 16, yPct: 40 },
  },
  {
    roomId: 'room-ielts-reading',
    title: 'IELTS Reading',
    subject: 'Languages',
    description: 'Timed passage drills.',
    onlineCount: 1,
    maxCapacity: 6,
    phase: 'focus',
    remainingText: '12:05 left',
    hostName: 'Vy',
    visibility: 'public',
    anchor: { xPct: 26, yPct: 50 },
  },
  {
    roomId: 'room-french-two',
    title: 'French for Two',
    subject: 'Languages',
    description: 'Quiet grammar review.',
    onlineCount: 0,
    maxCapacity: 6,
    phase: 'not_started',
    hostName: 'Cam',
    visibility: 'public',
    anchor: { xPct: 38, yPct: 42 },
  },
  {
    roomId: 'room-kanji-day',
    title: 'Kanji a Day',
    subject: 'Languages',
    description: 'Short kanji review session.',
    onlineCount: 1,
    maxCapacity: 6,
    phase: 'break',
    remainingText: '3:40 left',
    hostName: 'Tam',
    visibility: 'public',
    anchor: { xPct: 74, yPct: 46 },
  },
  {
    roomId: 'room-spanish-hour',
    title: 'Spanish Hour',
    subject: 'Languages',
    description: 'Conversation prep and reading.',
    onlineCount: 2,
    maxCapacity: 6,
    phase: 'focus',
    remainingText: '18:10 left',
    hostName: 'Linh',
    visibility: 'public',
    anchor: { xPct: 78, yPct: 58 },
  },
  {
    roomId: 'room-deutsch-a2',
    title: 'Deutsch A2',
    subject: 'Languages',
    description: 'Vocabulary cards and exercises.',
    onlineCount: 1,
    maxCapacity: 6,
    phase: 'focus',
    remainingText: '9:22 left',
    hostName: 'An',
    visibility: 'public',
    anchor: { xPct: 68, yPct: 38 },
  },
  {
    roomId: 'room-korean-basics',
    title: 'Korean Basics',
    subject: 'Languages',
    description: 'Hangul reading drills.',
    onlineCount: 1,
    maxCapacity: 6,
    phase: 'focus',
    remainingText: '15:00 left',
    hostName: 'Khanh',
    visibility: 'public',
    anchor: { xPct: 34, yPct: 60 },
  },
  {
    roomId: 'room-quiet-table',
    title: 'Quiet Table',
    subject: 'Any subject',
    description: 'Silent solo focus.',
    onlineCount: 0,
    maxCapacity: 6,
    phase: 'not_started',
    hostName: 'Nexus',
    visibility: 'public',
    anchor: { xPct: 84, yPct: 50 },
  },
];

export const LONG_NAME_TABLES: readonly HallTableItem[] = [
  {
    roomId: 'room-long-seminar',
    title: 'Comparative Historical Linguistics & Distributed Academic Writing Seminar Room',
    subject: 'Applied Phonetics & Academic Reading',
    description: 'Long-form dissertation reading and citation cross-checking.',
    onlineCount: 14,
    maxCapacity: 20,
    phase: 'focus',
    remainingText: '48:12 left',
    hostName: 'Alexandria-Montgomery-Fitzwilliam-the-Third',
    visibility: 'public',
    anchor: { xPct: 24, yPct: 44 },
  },
  ...SYNTHETIC_TABLES.slice(0, 3),
];

export const SYNTHETIC_FRIENDS: readonly HallFriendItem[] = [
  {
    userId: 'friend-minh',
    displayName: 'Minh',
    canDiscoverTable: true,
    table: {
      roomId: 'room-english-club',
      title: 'English Club',
      visibility: 'public',
      isActive: true,
    },
  },
  {
    userId: 'friend-linh',
    displayName: 'Linh',
    canDiscoverTable: true,
    table: {
      roomId: 'room-private-seminar',
      title: 'Secret Thesis Drafts',
      visibility: 'private',
      isActive: true,
    },
  },
  {
    userId: 'friend-bao',
    displayName: 'Bao',
    canDiscoverTable: false,
    table: {
      roomId: 'room-ielts-reading',
      title: 'IELTS Reading',
      visibility: 'public',
      isActive: true,
    },
  },
];

export function buildSyntheticPreview(
  table: HallTableItem,
  overrides: Partial<HallTablePreview> = {},
): HallTablePreview {
  return {
    roomId: table.roomId,
    title: table.title,
    subject: table.subject,
    visibility: table.visibility,
    hostName: table.hostName,
    onlineCount: table.onlineCount,
    maxCapacity: table.maxCapacity,
    phase: table.phase,
    remainingText: table.remainingText,
    join: { allowed: true, code: null },
    silent: { allowed: table.visibility === 'public', code: null },
    previewEnabled: true,
    viewerCount: 2,
    viewerNames: ['An', 'Khanh'],
    isHost: false,
    ...overrides,
  };
}

export function resolveScenarioPreset(
  scenario: FixtureScenario,
  selectedRoomId: string | null,
  tables: readonly HallTableItem[],
): {
  preview: HallPreviewState;
  actionState: HallActionState;
  currentSession: HallCurrentSession | null;
  tableDiscovery: HallDiscoveryState;
} {
  const activeTable =
    tables.find((t) => t.roomId === selectedRoomId) ?? tables[0] ?? SYNTHETIC_TABLES[0];

  switch (scenario) {
    case 'pending':
      return {
        preview: { status: 'loading', roomId: activeTable.roomId, data: null },
        actionState: { status: 'idle' },
        currentSession: null,
        tableDiscovery: { status: 'pending' },
      };
    case 'error':
      return {
        preview: {
          status: 'unavailable',
          roomId: activeTable.roomId,
          data: null,
          code: 'PREVIEW_UNAVAILABLE',
          retryable: true,
        },
        actionState: { status: 'idle' },
        currentSession: null,
        tableDiscovery: { status: 'error', errorMessage: "Couldn't load tables." },
      };
    case 'empty':
      return {
        preview: { status: 'idle', roomId: null, data: null },
        actionState: { status: 'idle' },
        currentSession: null,
        tableDiscovery: { status: 'idle' },
      };
    case 'unavailable':
      return {
        preview: {
          status: 'unavailable',
          roomId: activeTable.roomId,
          data: null,
          code: 'PREVIEW_UNAVAILABLE',
          retryable: true,
        },
        actionState: { status: 'idle' },
        currentSession: null,
        tableDiscovery: { status: 'idle' },
      };
    case 'in_progress':
      return {
        preview: {
          status: 'ready',
          roomId: activeTable.roomId,
          data: buildSyntheticPreview(activeTable),
        },
        actionState: { status: 'pending', intent: 'sit', roomId: activeTable.roomId },
        currentSession: null,
        tableDiscovery: { status: 'idle' },
      };
    case 'full':
      return {
        preview: {
          status: 'ready',
          roomId: activeTable.roomId,
          data: buildSyntheticPreview(activeTable, {
            onlineCount: activeTable.maxCapacity,
            join: { allowed: false, code: 'ROOM_FULL' },
            silent: { allowed: true, code: null },
          }),
        },
        actionState: { status: 'idle' },
        currentSession: null,
        tableDiscovery: { status: 'idle' },
      };
    case 'last_seat':
      return {
        preview: {
          status: 'ready',
          roomId: activeTable.roomId,
          data: buildSyntheticPreview(activeTable, {
            onlineCount: activeTable.maxCapacity,
            join: { allowed: false, code: 'ROOM_FULL' },
            silent: { allowed: true, code: null },
          }),
        },
        actionState: { status: 'last_seat_lost', roomId: activeTable.roomId },
        currentSession: null,
        tableDiscovery: { status: 'idle' },
      };
    case 'closed':
      return {
        preview: {
          status: 'ready',
          roomId: activeTable.roomId,
          data: buildSyntheticPreview(activeTable, {
            join: { allowed: false, code: 'ROOM_CLOSED' },
            silent: { allowed: false, code: 'ROOM_CLOSED' },
          }),
        },
        actionState: { status: 'idle' },
        currentSession: null,
        tableDiscovery: { status: 'idle' },
      };
    case 'denied':
      return {
        preview: {
          status: 'ready',
          roomId: activeTable.roomId,
          data: buildSyntheticPreview(activeTable, {
            join: { allowed: false, code: 'BANNED' },
            silent: { allowed: false, code: 'BANNED' },
          }),
        },
        actionState: { status: 'idle' },
        currentSession: null,
        tableDiscovery: { status: 'idle' },
      };
    case 'host_viewers':
      return {
        preview: {
          status: 'ready',
          roomId: activeTable.roomId,
          data: buildSyntheticPreview(activeTable, {
            isHost: true,
            viewerCount: 2,
            viewerNames: ['An', 'Khanh'],
          }),
        },
        actionState: { status: 'idle' },
        currentSession: null,
        tableDiscovery: { status: 'idle' },
      };
    case 'member_viewers':
      return {
        preview: {
          status: 'ready',
          roomId: activeTable.roomId,
          data: buildSyntheticPreview(activeTable, {
            isHost: false,
            viewerCount: 2,
            viewerNames: ['An', 'Khanh'],
          }),
        },
        actionState: { status: 'idle' },
        currentSession: null,
        tableDiscovery: { status: 'idle' },
      };
    case 'seated':
      return {
        preview: {
          status: 'ready',
          roomId: activeTable.roomId,
          data: buildSyntheticPreview(activeTable),
        },
        actionState: { status: 'idle' },
        currentSession: {
          roomId: 'room-kanji-day',
          roomTitle: 'Kanji a Day',
          role: 'seated',
        },
        tableDiscovery: { status: 'idle' },
      };
    default:
      return {
        preview: {
          status: 'ready',
          roomId: activeTable.roomId,
          data: buildSyntheticPreview(activeTable),
        },
        actionState: { status: 'idle' },
        currentSession: null,
        tableDiscovery: { status: 'idle' },
      };
  }
}
