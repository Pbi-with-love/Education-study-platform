import React from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronRight,
  Clock3,
  LoaderCircle,
  Plus,
  Radio,
  Sparkles,
  Users,
} from 'lucide-react';
import type { CreateRoomPayload, LastSessionRoom, Room } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Card } from '../../../components/ui/card';
import { formatTime } from '../format';
import { ROOM_MESSAGES } from '../state/messages';
import type { CreateRoomValues } from '../state/createRoom';
import { CreateRoomForm } from './create/CreateRoomForm';
import { roomTypeLabel } from '../state/roomTypes';

interface StudyLobbyProps {
  createForm: CreateRoomValues;
  onCreateFormChange: (updater: (prev: CreateRoomValues) => CreateRoomValues) => void;
  onCreateRoom: (payload: CreateRoomPayload) => void;
  topics?: string[];
  isCreatingRoom: boolean;
  roomStatusMessage: string;
  errorMessage: string;
  createError?: string;
  lastSession: LastSessionRoom | null;
  lobby: { publicRooms: Room[]; history: Room[] };
  isLobbyLoading: boolean;
  isJoiningRoom: string | null;
  onReloadLobby: () => void;
  onEnterRoom: (roomId: string, lurk?: boolean) => void;
  onViewRoom?: (room: Room) => void;
}

export const StudyLobby: React.FC<StudyLobbyProps> = ({
  createForm,
  onCreateFormChange,
  onCreateRoom,
  topics = [],
  isCreatingRoom,
  roomStatusMessage,
  errorMessage,
  createError = '',
  lastSession,
  lobby,
  isLobbyLoading,
  isJoiningRoom,
  onReloadLobby,
  onEnterRoom,
  onViewRoom,
}) => {
  const isNoticeStatus =
    Boolean(roomStatusMessage) && roomStatusMessage !== ROOM_MESSAGES.DEFAULT_LOBBY;

  return (
    <div className="space-y-6 md:space-y-8">
      {(errorMessage || isNoticeStatus) && (
        <div className="space-y-3">
          {errorMessage && (
            <div
              role="alert"
              className="rounded-2xl bg-danger-tint text-danger px-4 py-3 flex items-start gap-2 text-sm"
            >
              <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}
          {isNoticeStatus && (
            <div className="rounded-2xl bg-surface-1 border border-line px-4 py-3 text-sm text-fg">
              {roomStatusMessage}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_400px] xl:grid-rows-[auto_auto_1fr] gap-6 md:gap-8 items-start">
      {lastSession && (lastSession.join.allowed || lastSession.join.code === 'ROOM_FULL') && (
        <section className="xl:col-start-1 min-w-0">
          <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm text-fg-muted">Continue where you left off</p>
              <h3
                className="text-xl font-display font-bold text-fg line-clamp-2 break-words mt-1"
                title={lastSession.title}
              >
                {lastSession.title}
              </h3>
              <p className="text-sm text-fg-muted mt-1">
                {lastSession.topic && <span>{lastSession.topic} · </span>}
                Hosted by {lastSession.hostName || 'Nexus member'}
              </p>
              {!lastSession.join.allowed && (
                <p className="text-sm text-fg-muted mt-1">This room is full right now.</p>
              )}
            </div>
            <Button
              type="button"
              variant="soft"
              onClick={() => onEnterRoom(lastSession.id)}
              disabled={!lastSession.join.allowed || isJoiningRoom === lastSession.id}
              className="w-full sm:w-auto shrink-0"
            >
              <ChevronRight size={16} aria-hidden="true" />
              Rejoin
            </Button>
          </Card>
        </section>
      )}

      <section className="xl:col-start-1 min-w-0">
        <Card>
          <div className="mb-4">
            <p className="text-sm text-fg-muted">Public Rooms</p>
            <h3 className="text-xl font-display font-bold text-fg mt-1">
              Open study rooms
            </h3>
          </div>

          {isLobbyLoading ? (
            <div className="py-8 flex items-center justify-center gap-3 text-sm text-fg-muted">
              <LoaderCircle className="animate-spin text-primary" size={18} aria-hidden="true" />
              Loading lobby...
            </div>
          ) : lobby.publicRooms.length === 0 ? (
            <p className="text-sm text-fg-muted">
              No public rooms right now. Be the first to create one!
            </p>
          ) : (
            <div className="divide-y divide-line">
              {lobby.publicRooms.map((room) => (
                <div
                  key={room.id}
                  className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <p
                        className="text-base font-bold text-fg min-w-0 max-w-full line-clamp-2 break-words"
                        title={room.title}
                      >
                        {room.title}
                      </p>
                      {roomTypeLabel(room.roomType) && (
                        <Badge variant="neutral">{roomTypeLabel(room.roomType)}</Badge>
                      )}
                    </div>
                    <p className="text-sm text-fg-muted line-clamp-2 break-words">
                      {room.description || 'A live collaborative room waiting for the next participant.'}
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-subtle">
                      <span className="inline-flex items-center gap-2">
                        <Radio size={16} aria-hidden="true" />
                        {room.participantCount} of {room.maxCapacity} people online
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <BookOpen size={16} aria-hidden="true" />
                        {room.topic || 'General'}
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <Sparkles size={16} aria-hidden="true" />
                        {room.hostName || 'Nexus member'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
                    <Button
                      type="button"
                      variant="soft"
                      onClick={() => onViewRoom?.(room)}
                      disabled={isJoiningRoom === room.id}
                      className="w-full sm:w-auto"
                    >
                      {isJoiningRoom === room.id ? 'Joining...' : 'Join room'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </section>

      <section className="xl:col-start-2 xl:row-start-1 xl:row-span-3 min-w-0">
        <Card className="space-y-6">
          <div>
            <h2 className="text-2xl font-display font-bold text-fg flex items-center gap-2">
              <Plus size={20} className="text-accent shrink-0" aria-hidden="true" />
              Create a new room
            </h2>
            <p className="text-sm text-fg-muted mt-1">Start a focused learning session.</p>
          </div>

          <CreateRoomForm
            values={createForm}
            onChange={onCreateFormChange}
            topics={topics}
            isBusy={isCreatingRoom}
            serverError={createError}
            onSubmit={onCreateRoom}
          />
          {!isNoticeStatus && roomStatusMessage && (
            <p className="text-sm text-fg-muted">{roomStatusMessage}</p>
          )}
        </Card>
      </section>

      <section className="xl:col-start-1 min-w-0">
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
            <div>
              <p className="text-sm text-fg-muted">History</p>
              <h3 className="text-xl font-display font-bold text-fg mt-1">
                Jump back into recent rooms
              </h3>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={onReloadLobby}
              className="w-fit"
            >
              {isLobbyLoading ? 'Refreshing...' : 'Refresh'}
            </Button>
          </div>

          {isLobbyLoading ? (
            <div className="py-8 flex items-center justify-center gap-3 text-sm text-fg-muted">
              <LoaderCircle className="animate-spin text-primary" size={18} aria-hidden="true" />
              Loading lobby...
            </div>
          ) : lobby.history.length > 0 ? (
            <div className="divide-y divide-line">
              {lobby.history.map((room) => (
                <div
                  key={room.id}
                  className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <p
                        className="text-base font-bold text-fg min-w-0 max-w-full line-clamp-2 break-words"
                        title={room.title}
                      >
                        {room.title}
                      </p>
                      {roomTypeLabel(room.roomType) && (
                        <Badge variant="neutral">{roomTypeLabel(room.roomType)}</Badge>
                      )}
                    </div>
                    <p className="text-sm text-fg-muted line-clamp-2 break-words">
                      {room.description || 'Pick up where your previous study session left off.'}
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-subtle">
                      <span className="inline-flex items-center gap-2">
                        <Users size={16} aria-hidden="true" />
                        {room.participantCount} live
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <Clock3 size={16} aria-hidden="true" />
                        {room.lastJoinedAt ? formatTime(room.lastJoinedAt) : 'Recently'}
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <BookOpen size={16} aria-hidden="true" />
                        {room.topic || 'General'}
                      </span>
                    </div>
                  </div>

                  {room.status !== 'active' ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled
                      className="w-full sm:w-auto shrink-0"
                    >
                      Closed
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="soft"
                      onClick={() => onEnterRoom(room.id)}
                      disabled={isJoiningRoom === room.id}
                      className="w-full sm:w-auto shrink-0"
                    >
                      {isJoiningRoom === room.id ? 'Joining...' : 'Rejoin room'}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-fg-muted">
              No room history yet. Create one or join a public room below.
            </p>
          )}
        </Card>
      </section>
      </div>
    </div>
  );
};
