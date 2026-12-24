import React from 'react';
import type { FormEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronRight,
  Clock3,
  Eye,
  LoaderCircle,
  Plus,
  Radio,
  Sparkles,
  Users,
} from 'lucide-react';
import type { LastSessionRoom, Room } from '@nexus/contracts';
import { Page } from '../../../components/layout/Page';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Card } from '../../../components/ui/card';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { Textarea } from '../../../components/ui/textarea';
import { formatTime } from '../format';
import type { CreateRoomFormState } from '../types';

interface StudyLobbyProps {
  createForm: CreateRoomFormState;
  onCreateFormChange: (updater: (prev: CreateRoomFormState) => CreateRoomFormState) => void;
  onCreateRoom: (event: FormEvent) => void;
  isCreatingRoom: boolean;
  roomStatusMessage: string;
  errorMessage: string;
  lastSession: LastSessionRoom | null;
  lobby: { publicRooms: Room[]; history: Room[] };
  isLobbyLoading: boolean;
  isJoiningRoom: string | null;
  lurkModeRoomId: string | null;
  onLurkModeChange: (roomId: string | null) => void;
  onReloadLobby: () => void;
  onEnterRoom: (roomId: string, lurk?: boolean) => void;
}

export const StudyLobby: React.FC<StudyLobbyProps> = ({
  createForm,
  onCreateFormChange,
  onCreateRoom,
  isCreatingRoom,
  roomStatusMessage,
  errorMessage,
  lastSession,
  lobby,
  isLobbyLoading,
  isJoiningRoom,
  lurkModeRoomId,
  onLurkModeChange,
  onReloadLobby,
  onEnterRoom,
}) => {
  return (
    <Page>
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_400px] gap-6 md:gap-8 items-start">
        {lastSession && (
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
              </div>
              <Button
                type="button"
                variant="soft"
                onClick={() => onEnterRoom(lastSession.id)}
                disabled={isJoiningRoom === lastSession.id}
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
                Live rooms available right now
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
                        <Badge variant="neutral">{room.roomType}</Badge>
                      </div>
                      <p className="text-sm text-fg-muted line-clamp-2 break-words">
                        {room.description || 'A live collaborative room waiting for the next participant.'}
                      </p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-subtle">
                        <span className="inline-flex items-center gap-2">
                          <Radio size={16} aria-hidden="true" />
                          {room.participantCount} connected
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
                      <label className="inline-flex items-center gap-2 min-h-11 px-2 text-sm text-fg-muted hover:text-fg transition-colors duration-[var(--duration-interact)] ease-[var(--ease-interact)] select-none">
                        <input
                          type="checkbox"
                          className="size-5 rounded accent-primary"
                          checked={lurkModeRoomId === room.id}
                          onChange={(e) => onLurkModeChange(e.target.checked ? room.id : null)}
                        />
                        <Eye size={16} aria-hidden="true" />
                        Lurk
                      </label>
                      <Button
                        type="button"
                        variant="soft"
                        onClick={() => onEnterRoom(room.id, lurkModeRoomId === room.id)}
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

            <form onSubmit={onCreateRoom} className="space-y-4">
              <div>
                <Label htmlFor="lobby-room-title" className="block mb-2">
                  Room title
                </Label>
                <Input
                  id="lobby-room-title"
                  value={createForm.title}
                  onChange={(e) => onCreateFormChange((f) => ({ ...f, title: e.target.value }))}
                  placeholder="DSA - Graph Sprint"
                />
              </div>
              <div>
                <Label htmlFor="lobby-room-topic" className="block mb-2">
                  Topic
                </Label>
                <Input
                  id="lobby-room-topic"
                  value={createForm.topic}
                  onChange={(e) => onCreateFormChange((f) => ({ ...f, topic: e.target.value }))}
                  placeholder="Algorithms"
                />
              </div>
              <div>
                <Label htmlFor="lobby-room-description" className="block mb-2">
                  Description
                </Label>
                <Textarea
                  id="lobby-room-description"
                  value={createForm.description}
                  onChange={(e) => onCreateFormChange((f) => ({ ...f, description: e.target.value }))}
                  rows={3}
                  placeholder="Quiet focus room with live code discussion during breaks."
                  className="resize-none"
                />
              </div>
              <Button
                type="submit"
                variant="default"
                size="lg"
                disabled={isCreatingRoom}
                className="w-full"
              >
                {isCreatingRoom ? 'Creating room...' : 'Create room and enter'}
              </Button>
            </form>

            <p className="text-sm text-fg-muted">{roomStatusMessage}</p>

            {errorMessage && (
              <div role="alert" className="flex items-start gap-2 text-sm text-danger">
                <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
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
                        <Badge variant="neutral">{room.roomType}</Badge>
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
    </Page>
  );
};
