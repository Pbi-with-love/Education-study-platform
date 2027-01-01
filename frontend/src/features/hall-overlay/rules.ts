import type {
  HallActionState,
  HallAsyncState,
  HallCurrentSession,
  HallFilteredFriend,
  HallFriendItem,
  HallFriendTableRef,
  HallPreviewBanner,
  HallPreviewModel,
  HallPreviewState,
  HallTableItem,
  HallTablePhase,
  HallView,
} from './types';

function clampNonNegativeInt(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.trunc(value);
}

/** Format occupancy counts safely for table tags, list rows, and preview details. */
export function formatOccupancy(onlineCount: number, maxCapacity: number): string {
  return `${clampNonNegativeInt(onlineCount)} online · up to ${clampNonNegativeInt(maxCapacity)}`;
}

/** Format a table phase label for preview details. */
export function formatPhaseLabel(phase: HallTablePhase): string {
  switch (phase) {
    case 'focus':
      return 'Focus';
    case 'break':
      return 'Break';
    case 'open':
      return 'Open';
    case 'not_started':
      return 'Not started';
  }
}

/** Format a table phase label for compact list rows. */
export function formatListPhaseLabel(phase: HallTablePhase): string {
  if (phase === 'focus') return 'Focusing';
  return formatPhaseLabel(phase);
}

/** Format the "Now" line combining phase and optional remaining time. */
export function formatNowLine(phase: HallTablePhase, remainingText?: string): string {
  const label = formatPhaseLabel(phase);
  const trimmed = remainingText?.trim();
  return trimmed ? `${label} · ${trimmed}` : label;
}

/** Derive 1-2 uppercase initials from a synthetic display label. */
export function getAvatarInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

/** Deduplicate tables by roomId while keeping the first occurrence order. */
export function dedupeTables(tables: readonly HallTableItem[]): HallTableItem[] {
  const seen = new Set<string>();
  const result: HallTableItem[] = [];
  for (const table of tables) {
    if (!seen.has(table.roomId)) {
      seen.add(table.roomId);
      result.push(table);
    }
  }
  return result;
}

/** Filter deduplicated tables by free-text query and subject pill. */
export function filterTables(
  tables: readonly HallTableItem[],
  query: string,
  subject: string,
): HallTableItem[] {
  const deduped = dedupeTables(tables);
  const q = query.trim().toLowerCase();
  const normalizedSubject = subject.trim().toLowerCase();

  return deduped.filter((table) => {
    if (normalizedSubject && normalizedSubject !== 'all') {
      if (table.subject.toLowerCase() !== normalizedSubject) {
        return false;
      }
    }
    if (!q) return true;
    return (
      table.title.toLowerCase().includes(q) ||
      table.subject.toLowerCase().includes(q) ||
      table.hostName.toLowerCase().includes(q) ||
      (table.description ? table.description.toLowerCase().includes(q) : false)
    );
  });
}

/** Return a friend's currently authorized public table, or null when hidden, private, or closed. */
export function getPermittedFriendTable(
  friend: HallFriendItem,
  tablesById: ReadonlyMap<string, HallTableItem>,
): HallFriendTableRef | null {
  if (!friend.canDiscoverTable || !friend.table || !friend.table.isActive) {
    return null;
  }
  if (friend.table.visibility !== 'public') {
    return null;
  }
  const authoritative = tablesById.get(friend.table.roomId);
  if (authoritative && authoritative.visibility !== 'public') {
    return null;
  }
  if (authoritative) {
    return {
      ...friend.table,
      title: authoritative.title,
      visibility: authoritative.visibility,
    };
  }
  return friend.table;
}

export function friendLocationLabel(table: HallFilteredFriend['permittedTable'], unavailable: boolean): string {
  if (unavailable) return 'Location can’t be checked right now.';
  return table?.title ?? 'Table not shared';
}

/** Filter friends without ever leaking private or revoked table names through search. */
export function filterFriends(
  friends: readonly HallFriendItem[],
  query: string,
  tablesById: ReadonlyMap<string, HallTableItem>,
): HallFilteredFriend[] {
  const q = query.trim().toLowerCase();
  const results: HallFilteredFriend[] = [];

  for (const friend of friends) {
    const permittedTable = getPermittedFriendTable(friend, tablesById);
    if (q) {
      const matchesName = friend.displayName.toLowerCase().includes(q);
      const matchesPermittedTable = permittedTable
        ? permittedTable.title.toLowerCase().includes(q)
        : false;
      if (!matchesName && !matchesPermittedTable) {
        continue;
      }
    }
    results.push({ friend, permittedTable });
  }

  return results;
}

/** Create initial state for monotonic async request tracking. */
export function createInitialAsyncState<T>(initialData: T): HallAsyncState<T> {
  return {
    data: initialData,
    pending: false,
    errorMessage: null,
    latestRequestId: 0,
  };
}

/** Mark an async request in flight and advance the monotonic request ID. */
export function startAsyncRequest<T>(state: HallAsyncState<T>): HallAsyncState<T> {
  return {
    ...state,
    pending: true,
    errorMessage: null,
    latestRequestId: state.latestRequestId + 1,
  };
}

/** Apply an async response only if its requestId matches the latest issued request. */
export function applyAsyncResponse<T>(
  state: HallAsyncState<T>,
  payload: { requestId: number; data: T },
): HallAsyncState<T> {
  if (payload.requestId !== state.latestRequestId) {
    return state;
  }
  return {
    ...state,
    data: payload.data,
    pending: false,
    errorMessage: null,
  };
}

/** Apply an async error only if its requestId matches the latest issued request. */
export function applyAsyncError<T>(
  state: HallAsyncState<T>,
  payload: { requestId: number; errorMessage: string },
): HallAsyncState<T> {
  if (payload.requestId !== state.latestRequestId) {
    return state;
  }
  return {
    ...state,
    pending: false,
    errorMessage: payload.errorMessage,
  };
}

/** Serialize only table search, subject, and view into URL query params (never friend queries). */
export function buildTableUrlSearch(input: {
  tableQuery: string;
  subject: string;
  view: HallView;
}): string {
  const params = new URLSearchParams();
  const q = input.tableQuery.trim();
  if (q) {
    params.set('q', q);
  }
  if (input.subject && input.subject !== 'All') {
    params.set('subject', input.subject);
  }
  if (input.view) {
    params.set('view', input.view);
  }
  return params.toString();
}

const DENIED_CODES = new Set(['BANNED', 'INVITE_REQUIRED', 'INVITE_INVALID', 'FORBIDDEN']);

function resolveReadyBanner(
  previewData: NonNullable<Extract<HallPreviewState, { status: 'ready' }>['data']>,
  actionState: HallActionState,
  sessionToLeave: HallCurrentSession | null,
): HallPreviewBanner | null {
  if (sessionToLeave) {
    const change = sessionToLeave.roomId === previewData.roomId ? 'changing roles' : 'switching tables';
    return {
      tone: 'info',
      message: `You are currently in ${sessionToLeave.roomTitle}. Leave before ${change}.`,
      offerOtherTables: false,
      offerLeave: true,
    };
  }

  if (actionState.status === 'last_seat_lost' && actionState.roomId === previewData.roomId) {
    return {
      tone: 'warning',
      message: 'That seat was taken.',
      offerOtherTables: true,
      offerLeave: false,
    };
  }

  const joinCode = previewData.join.code;
  const silentCode = previewData.silent.code;

  if (joinCode === 'ALREADY_SEATED' || joinCode === 'INVALID_STATE'
    || (actionState.status === 'error' && actionState.roomId === previewData.roomId
      && (actionState.code === 'ALREADY_SEATED' || actionState.code === 'INVALID_STATE'))) {
    return {
      tone: 'info',
      message: 'Leave your current table or Watch visit before entering here. It may be open in another tab.',
      offerOtherTables: false,
      offerLeave: false,
    };
  }

  if (joinCode === 'ROOM_CLOSED' || silentCode === 'ROOM_CLOSED') {
    return {
      tone: 'danger',
      message: 'This table is closed.',
      offerOtherTables: true,
      offerLeave: false,
    };
  }

  if (joinCode === 'BANNED' || silentCode === 'BANNED') {
    return {
      tone: 'danger',
      message: 'You are banned from this table and do not have access.',
      offerOtherTables: true,
      offerLeave: false,
    };
  }

  if ((joinCode && DENIED_CODES.has(joinCode)) || (silentCode && DENIED_CODES.has(silentCode))) {
    return {
      tone: 'danger',
      message: 'You do not have access to this table.',
      offerOtherTables: true,
      offerLeave: false,
    };
  }

  if (joinCode === 'ROOM_FULL' || joinCode === 'LAST_SEAT_TAKEN') {
    return {
      tone: 'warning',
      message: 'This table is full.',
      offerOtherTables: true,
      offerLeave: false,
    };
  }

  if (actionState.status === 'error' && (!actionState.roomId || actionState.roomId === previewData.roomId)) {
    return {
      tone: 'danger',
      message: actionState.message ?? 'Could not complete that request.',
      offerOtherTables: false,
      offerLeave: false,
    };
  }

  return null;
}

/** Resolve authoritative preview permissions, host-only viewer names, and edge banners. */
export function resolvePreviewModel(
  preview: HallPreviewState,
  actionState: HallActionState,
  currentSession: HallCurrentSession | null,
): HallPreviewModel {
  if (preview.status !== 'ready') {
    return {
      status: preview.status,
      roomId: preview.roomId ?? null,
      data: null,
      canSit: false,
      canWatch: false,
      showWatchOption: false,
      isPending: false,
      isRoomFull: false,
      requiresLeave: false,
      viewerCount: 0,
      visibleViewerNames: [],
      banner:
        preview.status === 'unavailable'
          ? {
              tone: 'danger',
              message: preview.errorMessage ?? 'Table preview is unavailable.',
              offerOtherTables: true,
              offerLeave: false,
            }
          : null,
    };
  }

  const data = preview.data;
  const isPending = actionState.status === 'pending' && actionState.roomId === data.roomId;
  const isLastSeatLost =
    actionState.status === 'last_seat_lost' && actionState.roomId === data.roomId;
  const isPrivate = data.visibility === 'private';
  const isRoomFull = isLastSeatLost || data.join.code === 'ROOM_FULL' || data.join.code === 'LAST_SEAT_TAKEN';

  const showWatchOption =
    !isPrivate &&
    !data.isGroup &&
    data.previewEnabled &&
    data.silent.allowed &&
    data.silent.code !== 'PREVIEW_DISABLED';

  const conflict = data.join.code === 'ALREADY_SEATED' || data.join.code === 'INVALID_STATE'
    || (actionState.status === 'error' && actionState.roomId === data.roomId
      && (actionState.code === 'ALREADY_SEATED' || actionState.code === 'INVALID_STATE'));
  const sitAllowed = data.join.allowed && !isRoomFull && !conflict;
  const requiresLeave = currentSession !== null && (
    conflict || currentSession.roomId !== data.roomId ||
    (currentSession.role === 'seated' ? showWatchOption : sitAllowed)
  );
  const canSit = sitAllowed && currentSession === null && !isPending;
  const canWatch = showWatchOption && currentSession === null && !isPending && !conflict;

  return {
    status: 'ready',
    roomId: data.roomId,
    data,
    canSit,
    canWatch,
    showWatchOption,
    isPending,
    isRoomFull,
    requiresLeave,
    viewerCount: clampNonNegativeInt(data.viewerCount),
    visibleViewerNames: data.isHost ? [...(data.viewerNames ?? [])] : [],
    banner: resolveReadyBanner(data, actionState, requiresLeave ? currentSession : null),
  };
}
