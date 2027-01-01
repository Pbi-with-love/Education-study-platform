import type { RoomState, RoomPhase, PomodoroState, RoomEntry, ErrorCode, SeatId } from '@nexus/contracts';
import type { RoomRepository, RoomRow, LiveRooms } from '../repositories/repository.ts';
import type { Database } from '../../../platform/db.ts';
import type { Identity } from '../../identity/index.ts';
import type { MediaAccess } from '../../media/index.ts';
import type { Groups } from '../../groups/index.ts';
import crypto from 'node:crypto';
import type { PlacementRoom } from '../policies/halls.ts';
export type ClosedStays = { ended: boolean; users: string[] };
export type RoomSessions = {
  places(roomId: string, userId: string, tx: Database): Promise<{ insideCount: number; inside: boolean }>;
  prepareCreate(userId: string, tx: Database, requestId: string | undefined, input: string,
    departed: (roomId: string, departure: ClosedStays) => void): Promise<RoomEntry | undefined>;
  startSession(
    room: { id: string; title: string; roomType: string; hostUserId: string; capacity: number },
    tx: Database, requestId?: string, input?: string,
  ): Promise<RoomEntry>;
  claim(userId: string, roomId: string, lurk: boolean): () => void;
  entryConflicts(roomId: string, userId: string, capacity: number): Promise<{ join: ErrorCode | null; silent: ErrorCode | null }>;
  announce(roomId: string, departure: ClosedStays): void;
  closeAttendance(roomId: string, userId: string, tx: Database): Promise<ClosedStays>;
  memberChanged(roomId: string, userId: string): Promise<void>;
  removeSockets(roomId: string, userId: string, reason: 'kicked' | 'banned' | 'left_group', result: ClosedStays): void;
  endSessions(roomId: string, tx: Database): Promise<ClosedStays>;
  openRooms(userId: string, tx: Database): Promise<string[]>;
  longestPresent(roomId: string, userId: string, tx: Database): Promise<string | undefined>;
  livePreview(roomId: string, userId: string): Promise<{
    sessionId: string | null; inside: boolean; insideCount: number; online: number; state: RoomState;
    phase: RoomPhase | null; timer: PomodoroState | null; serverTime: number;
  }>;
  liveRooms(tx?: Database): Promise<LiveRooms>;
  watching(roomId: string, userId: string): boolean;
  /** Confirmed, unexpired stays in these rooms, in chair order. */
  seatedHolds(roomIds: string[], tx: Database): Promise<{ holdId: string; roomId: string; userId: string; seatId: SeatId }[]>;
  seatedRooms(userIds: string[]): Promise<string[]>;
  /** Stays with a ready tab, as of now. */
  readyHolds(): Set<string>;
  studyTimes(roomIds: string[], tx: Database): Promise<Map<string, Pick<PlacementRoom, 'lastStayAt' | 'live' | 'held'>>>;
};
export type RoomDeps = {
  repo: RoomRepository;
  media?: Pick<MediaAccess, 'markModeration' | 'moderation' | 'markPreview' | 'previewPending' | 'userLeft'>;
  groups: Pick<Groups, 'members' | 'isMember' | 'lock' | 'group' | 'requireMember' | 'placesFor'>;
  hasPass?: (userId: string, roomId: string, tx?: Database) => Promise<boolean>;
  identity: Pick<Identity, 'checkEntryAccount' | 'requireAccount' | 'publicProfiles' | 'publicNames' | 'seatedLooks' | 'topicIds'>;
  sessions: RoomSessions;
  announceClosed: (roomId: string, userId: string | null, closed: ClosedStays) => void;
  /** After a room was made: hand out tables, then tell the hall. */
  created?: (roomId: string) => Promise<void>;
  previewChanged?: (roomId: string) => Promise<void>;
  banChanged?: (userId: string) => void;
};
// A room whose host deleted their account has none.
export const nameHost = (hostId: string | null, profile?: { displayName: string | null }) =>
  hostId ? profile?.displayName ?? null : 'Deleted user';

export function makeSlug(title: string) {
  const base =
    String(title || 'room')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'room';

  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}

export function mapRoom(row: RoomRow) {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    description: row.description,
    roomType: row.room_type,
    difficultyLevel: row.difficulty_level,
    visibility: row.visibility,
    maxCapacity: row.max_capacity,
    status: row.status,
    hostUserId: row.host_user_id,
    hostName: row.host_name,
    topic: row.topic_name,
    state: row.state ?? 'open',
    participantCount: Number(row.participant_count || 0),
    joinedAt: row.joined_at,
    lastJoinedAt: row.last_joined_at,
    coverImageUrl: row.cover_image_url,
    activeSessionId: row.active_session_id,
    createdAt: row.created_at,
  };
}

export type RoomView = ReturnType<typeof mapRoom>;

export function createListed({
  identity,
}: Pick<RoomDeps, 'identity'>) {
  /** Rooms as lists show them, with who is host and what is going on inside. */
  async function listed(rows: RoomRow[], live: Awaited<ReturnType<RoomSessions['liveRooms']>>) {
    const profiles = await identity.publicProfiles(rows.map((row) => row.host_user_id));
    return (row: RoomRow) => {
      const session = live.get(row.id);
      return mapRoom({
        ...row,
        host_name: nameHost(row.host_user_id, profiles.get(row.host_user_id)),
        state: session?.state,
        participant_count: session?.online ?? 0,
        active_session_id: session?.sessionId ?? null,
      });
    };
  }
  return listed;
}
