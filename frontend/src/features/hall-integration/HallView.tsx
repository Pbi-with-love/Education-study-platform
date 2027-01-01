import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Room } from '@nexus/contracts';
import { AvatarEditor, type AvatarAppearance } from '../hall-avatar';
import type { HallActionState, HallCurrentSession, HallPanel, HallVisibility } from '../hall-overlay';
import { errorText } from '../../lib/errors';
import { useLiveEvent } from '../live';
import { useHallData, type Loaded } from './state';
import { HallStage, type HallStageProps } from './view';

export type HallViewProps = {
  userId: string;
  selfName: string;
  results: Room[];
  firstPage: Room[];
  roomsStatus: Loaded;
  onRefreshRooms(): void;
  onEnter(roomId: string, slug: string, watching: boolean): Promise<boolean>;
  errorMessage: string;
  entryErrorCode?: string;
  currentSession?: HallCurrentSession | null;
  onCancelEntry?: () => void;
  onLeaveCurrentTable?: () => Promise<void>;
  onOpenRoomPage(slug: string): void;
  onPreviewed(roomId: string): void;
} & Pick<
  HallStageProps,
  | 'tableSearch'
  | 'onTableSearch'
  | 'onClearFilters'
  | 'slots'
  | 'nav'
  | 'onNavigate'
  | 'onOpenProfile'
  | 'startRoomId'
  | 'entryNote'
  | 'onListView'
  | 'onUnsupported'
>;

function subscribeOnline(change: () => void): () => void {
  window.addEventListener('online', change);
  window.addEventListener('offline', change);
  return () => {
    window.removeEventListener('online', change);
    window.removeEventListener('offline', change);
  };
}

/** The 3D view of Explore: the stage, its data, entry and the avatar editor. */
export function HallView({
  userId,
  results,
  firstPage,
  onRefreshRooms,
  onEnter,
  errorMessage,
  entryErrorCode,
  currentSession,
  onCancelEntry,
  onLeaveCurrentTable,
  onOpenRoomPage,
  onPreviewed,
  ...stage
}: HallViewProps) {
  const [panel, setPanel] = useState<HallPanel | null>(null);
  const [openRoomId, setOpenRoomId] = useState<string | null>(null);
  const [active, setActive] = useState(false);
  const [friendsWanted, setFriendsWanted] = useState(false);
  const [editing, setEditing] = useState(false);
  const [entry, setEntry] = useState<HallActionState>({ status: 'idle' });
  const actionRef = useRef<object | null>(null);
  const [visibility, setVisibility] = useState<HallVisibility>('public');
  const [visibilityUnconfirmed, setVisibilityUnconfirmed] = useState(false);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);

  const data = useHallData({ active, userId, openRoomId, friendsWanted, results, firstPage });

  useLiveEvent('hall:invalidate', ({ scope }) => {
    if (scope === 'tables') onRefreshRooms();
  });

  useEffect(() => {
    if (openRoomId) onPreviewed(openRoomId);
  }, [openRoomId]);

  const cancel = useCallback(() => {
    if (!actionRef.current) return;
    actionRef.current = null;
    onCancelEntry?.();
  }, [onCancelEntry]);
  useEffect(() => cancel, [cancel]);

  function cancelEntry() {
    cancel();
    setEntry({ status: 'idle' });
  }

  const publicTable = data.preview.data?.visibility === 'public' && !data.preview.data.isGroup;
  const disclosure = publicTable && data.preview.data?.correlatedEntry
    && data.prefs.status === 'ready' && data.prefs.visibility === null;

  const slugOf = (roomId: string): string =>
    [...results, ...firstPage].find((room) => room.id === roomId)?.slug ?? roomId;

  /** The one way into a table: Sit down and Watch silently. */
  async function enter(roomId: string, watching: boolean, disclosed?: HallVisibility): Promise<void> {
    if (actionRef.current) return;
    const action = {};
    actionRef.current = action;
    setVisibilityUnconfirmed(false);
    setEntry({ status: 'pending', intent: watching ? 'watch' : 'sit', roomId });
    try {
      // Never save a choice the learner did not have on screen at this click.
      if (!watching && disclosure && disclosed) {
        try {
          await data.saveVisibility(disclosed, data.prefs.visibilityRevision);
        } catch (error) {
          if (actionRef.current !== action) return;
          if (error && typeof error === 'object' && 'code' in error && error.code === 'INVALID_STATE') throw error;
          setVisibilityUnconfirmed(true);
        }
      }
      if (actionRef.current !== action) return;
      const entered = await onEnter(roomId, slugOf(roomId), watching);
      if (!entered && actionRef.current === action) {
        setEntry({ status: 'error', roomId });
        data.retry();
      }
    } catch (error) {
      if (actionRef.current === action) {
        setEntry({ status: 'error', roomId, message: errorText(error) });
      }
    } finally {
      if (actionRef.current === action) actionRef.current = null;
    }
  }

  async function leave(roomId: string): Promise<void> {
    if (actionRef.current || !onLeaveCurrentTable) return;
    const action = {};
    actionRef.current = action;
    setEntry({ status: 'pending', intent: 'leave', roomId });
    try {
      await onLeaveCurrentTable();
      if (actionRef.current === action) {
        setEntry({ status: 'idle' });
        data.retry();
      }
    } finally {
      if (actionRef.current === action) actionRef.current = null;
    }
  }

  // The room page helps where the hall cannot let you in, except when the table is only full.
  const join = data.preview.data?.join;
  const locked = data.preview.status === 'unavailable' && data.preview.retryable === false;
  const refused =
    (entry.status === 'error' && entry.roomId === openRoomId) || join?.allowed === false;
  const attemptCode = entry.status === 'error' && !entry.message ? entryErrorCode : undefined;
  const blocked = [attemptCode, join?.code].some((code) =>
    code === 'ROOM_FULL' || code === 'ALREADY_SEATED' || code === 'INVALID_STATE');
  const offerRoomPage = locked || (refused && !blocked && !currentSession);
  const actionState: HallActionState = entry.status !== 'error' ? entry
    : attemptCode === 'ROOM_FULL' ? { status: 'last_seat_lost', roomId: entry.roomId! }
    : { ...entry, code: attemptCode, message: entry.message || errorMessage || undefined };

  async function saveLook(next: AvatarAppearance): Promise<AvatarAppearance> {
    const saved = await data.saveLook(next);
    setEditing(false);
    return saved;
  }

  return (
    <div className="relative h-full w-full">
      <div className="h-full w-full" inert={editing}>
        <HallStage
          {...stage}
          listOnly={data.listOnly}
          tables={data.tables}
          friends={data.friends}
          prefs={data.prefs}
          preview={data.preview}
          entry={actionState}
          entryControls={{
            visibility: publicTable && data.prefs.status === 'ready' ? data.prefs.visibility : null,
            choice: disclosure ? visibility : null,
            onChoice: setVisibility,
            onCancel: cancelEntry,
            savingFailed: visibilityUnconfirmed || (publicTable && data.prefs.status === 'error'),
          }}
          currentSession={currentSession}
          onLeaveCurrentTable={() => { if (openRoomId) void leave(openRoomId); }}
          online={online}
          paused={editing}
          reducedMotion={false}
          openRoomId={openRoomId}
          onOpenRoom={(roomId) => {
            if (roomId === openRoomId) return;
            cancelEntry();
            setOpenRoomId(roomId);
            setVisibility('public');
            setVisibilityUnconfirmed(false);
          }}
          onOpenRoomPage={offerRoomPage ? (roomId) => onOpenRoomPage(slugOf(roomId)) : undefined}
          panel={panel}
          onPanel={(next) => {
            setPanel(next);
            if (next !== 'preview') {
              cancelEntry();
              setOpenRoomId(null);
            }
          }}
          onSit={(roomId, disclosed) => void enter(roomId, false, disclosed)}
          onWatch={(roomId) => void enter(roomId, true)}
          onFriendsWanted={setFriendsWanted}
          onVisibility={data.saveVisibility}
          onEditLook={() => {
            setPanel(null);
            setEditing(true);
          }}
          onRetry={() => {
            data.retry();
            onRefreshRooms();
          }}
          onReady={() => setActive(true)}
        />
      </div>
      {editing && (
        <div className="absolute inset-0 z-40 overflow-auto bg-surface">
          <AvatarEditor value={data.prefs.look} onSave={saveLook} onCancel={() => setEditing(false)} />
        </div>
      )}
    </div>
  );
}
