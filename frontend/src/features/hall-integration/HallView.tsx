import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Room } from '@nexus/contracts';
import { AvatarEditor, type AvatarAppearance } from '../hall-avatar';
import type { HallActionState, HallPanel } from '../hall-overlay';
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
  const enteringRef = useRef(false);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);

  const data = useHallData({ active, userId, openRoomId, friendsWanted, results, firstPage });

  useLiveEvent('hall:invalidate', ({ scope }) => {
    if (scope === 'tables') onRefreshRooms();
  });

  useEffect(() => {
    if (openRoomId) onPreviewed(openRoomId);
  }, [openRoomId]);

  const slugOf = (roomId: string): string =>
    [...results, ...firstPage].find((room) => room.id === roomId)?.slug ?? roomId;

  /** The one way into a table: Sit down and Watch silently. */
  async function enter(roomId: string, watching: boolean): Promise<void> {
    if (enteringRef.current) return;
    enteringRef.current = true;
    setEntry({ status: 'pending', intent: watching ? 'watch' : 'sit', roomId });
    let entered = false;
    try {
      entered = await onEnter(roomId, slugOf(roomId), watching);
    } finally {
      enteringRef.current = false;
      if (!entered) {
        setEntry({ status: 'error', roomId });
        data.retry(); // the Preview may show why
      }
    }
  }

  // The room page helps where the hall cannot let you in, except when the table is only full.
  const join = data.preview.data?.join;
  const locked = data.preview.status === 'unavailable' && data.preview.retryable === false;
  const refused =
    (entry.status === 'error' && entry.roomId === openRoomId) || join?.allowed === false;
  const offerRoomPage = locked || (refused && join?.code !== 'ROOM_FULL');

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
          tables={data.tables}
          friends={data.friends}
          prefs={data.prefs}
          preview={data.preview}
          entry={entry.status === 'error' ? { ...entry, message: errorMessage } : entry}
          online={online}
          paused={editing}
          reducedMotion={false}
          openRoomId={openRoomId}
          onOpenRoom={(roomId) => {
            setOpenRoomId(roomId);
            setEntry((current) => (current.status === 'pending' ? current : { status: 'idle' }));
          }}
          onOpenRoomPage={offerRoomPage ? (roomId) => onOpenRoomPage(slugOf(roomId)) : undefined}
          panel={panel}
          onPanel={(next) => {
            setPanel(next);
            if (next !== 'preview') setOpenRoomId(null);
          }}
          onSit={(roomId) => void enter(roomId, false)}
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
