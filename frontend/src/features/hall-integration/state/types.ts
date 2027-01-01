import type {
  AnchorId,
  AvatarAppearance,
  HallFriendsResponse,
  Room,
  RoomState,
  SeatId,
} from '@nexus/contracts';
import type { AvatarAppearance as EditorLook } from '../../hall-avatar';
import type { HallPreviewState } from '../../hall-overlay';

export type Loaded = 'idle' | 'loading' | 'ready' | 'error' | 'missing'; // missing: older backend (404)
export type HallTable = {
  roomId: string; title: string; topic: string | null; description: string | null; hostName: string;
  state: RoomState; online: number; capacity: number;
  anchorId: AnchorId | null;                               // null: no place in the hall
  seats: { seatId: SeatId; name: string | null }[] | null; // null: unknown or expired, "Updating…"
  matches: boolean;                                        // false: hidden by the filters
};
export type HallFriends = { status: Loaded; list: HallFriendsResponse['friends'] };
export type HallPrefs = { status: Loaded; visibility: 'public' | 'private' | null; visibilityRevision?: number; look: AvatarAppearance }; // confirmed only when ready

// D1b. Tables come in the order of results, then the rest of firstPage.
export type UseHallData = (input: {
  active: boolean; userId: string; openRoomId: string | null; friendsWanted: boolean; // not active: no request, no sync
  results: Room[]; firstPage: Room[];                      // current results; first unfiltered page
}) => {
  listOnly: boolean;
  tables: HallTable[]; friends: HallFriends; prefs: HallPrefs; preview: HallPreviewState; retry(): void;
  saveLook(next: EditorLook): Promise<AvatarAppearance>; saveVisibility(next: 'public' | 'private', expectedRevision?: number): Promise<void>;
};
