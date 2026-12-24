import React from 'react';
import type { FormEvent } from 'react';
import {
  BookOpen,
  BrainCircuit,
  ChevronRight,
  Clock3,
  Eye,
  History,
  LoaderCircle,
  Plus,
  Radio,
  Sparkles,
  Users,
} from 'lucide-react';
import type { LastSessionRoom, Room } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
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
    <div className="min-h-[calc(100dvh-var(--topbar-h))] p-4 md:p-8 pb-24 md:pb-8">
      <div className="flex flex-col xl:flex-row gap-6 md:gap-8">
        {/* Create room panel */}
        <section className="xl:w-[420px] min-w-0 glass rounded-[32px] p-6 md:p-8 h-fit">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-12 h-12 rounded-2xl bg-blue-500/15 flex items-center justify-center">
              <Plus size={20} className="text-blue-400" />
            </div>
            <div>
              <h2 className="text-2xl font-display font-bold">Create a new room</h2>
              <p className="text-sm text-fg-muted">Start a focused learning session.</p>
            </div>
          </div>

          <form onSubmit={onCreateRoom} className="space-y-4">
            <Label className="block text-base normal-case tracking-normal text-fg">
              <span className="text-xs uppercase tracking-[0.24em] text-fg-muted">Room title</span>
              <Input
                value={createForm.title}
                onChange={(e) => onCreateFormChange((f) => ({ ...f, title: e.target.value }))}
                placeholder="DSA - Graph Sprint"
                className="mt-2 rounded-2xl px-4 py-3.5 text-base"
              />
            </Label>
            <Label className="block text-base normal-case tracking-normal text-fg">
              <span className="text-xs uppercase tracking-[0.24em] text-fg-muted">Topic</span>
              <Input
                value={createForm.topic}
                onChange={(e) => onCreateFormChange((f) => ({ ...f, topic: e.target.value }))}
                placeholder="Algorithms"
                className="mt-2 rounded-2xl px-4 py-3.5 text-base"
              />
            </Label>
            <Label className="block text-base normal-case tracking-normal text-fg">
              <span className="text-xs uppercase tracking-[0.24em] text-fg-muted">Description</span>
              <Textarea
                value={createForm.description}
                onChange={(e) => onCreateFormChange((f) => ({ ...f, description: e.target.value }))}
                rows={3}
                placeholder="Quiet focus room with live code discussion during breaks."
                className="mt-2 rounded-2xl px-4 py-3.5 text-base resize-none"
              />
            </Label>
            <Button
              type="submit"
              variant="default"
              size="lg"
              disabled={isCreatingRoom}
              className="w-full h-auto py-3.5 text-base disabled:opacity-60"
            >
              {isCreatingRoom ? 'Creating room...' : 'Create room and enter'}
            </Button>
          </form>

          <div className="mt-6 glass-dark rounded-[24px] p-5">
            <div className="flex items-center gap-2 mb-3">
              <BrainCircuit size={18} className="text-blue-400" />
              <p className="font-semibold">Room status</p>
            </div>
            <p className="text-sm text-fg-muted">{roomStatusMessage}</p>
            {errorMessage && <p className="text-sm text-red-200 mt-3">{errorMessage}</p>}
          </div>
        </section>

        {/* Room lists */}
        <section className="flex-1 min-w-0 space-y-6 md:space-y-8">
          {/* Smart rejoin */}
          {lastSession && (
            <div className="glass rounded-[32px] p-6 border border-blue-500/25">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-[0.28em] text-blue-400 mb-1">Continue where you left off</p>
                  <p className="font-semibold text-lg">{lastSession.title}</p>
                  <p className="text-sm text-fg-muted mt-0.5">
                    {lastSession.topic && <span>{lastSession.topic} · </span>}
                    Hosted by {lastSession.hostName || 'Nexus member'}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="default"
                  onClick={() => onEnterRoom(lastSession.id)}
                  disabled={isJoiningRoom === lastSession.id}
                  className="shrink-0 h-auto px-5 py-2.5 text-base disabled:opacity-60"
                >
                  <ChevronRight size={16} />
                  Rejoin
                </Button>
              </div>
            </div>
          )}

          {/* History */}
          <div className="glass rounded-[32px] p-6 md:p-8">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
              <div>
                <p className="text-xs uppercase tracking-[0.28em] text-blue-400 mb-2">History</p>
                <h3 className="text-2xl font-display font-bold">Jump back into recent rooms</h3>
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={onReloadLobby}
                className="h-auto px-4 py-2 text-sm font-medium w-fit"
              >
                {isLobbyLoading ? 'Refreshing...' : 'Refresh'}
              </Button>
            </div>

            {isLobbyLoading ? (
              <div className="py-12 flex items-center justify-center text-fg-muted">
                <LoaderCircle className="animate-spin mr-3" size={18} />
                Loading lobby...
              </div>
            ) : lobby.history.length > 0 ? (
              <div className="grid md:grid-cols-2 gap-4">
                {lobby.history.map((room) => (
                  <div key={room.id} className="glass-dark rounded-[24px] p-5 border border-white/8 min-w-0">
                    <div className="flex items-start justify-between gap-4 mb-4">
                      <div className="min-w-0">
                        <p className="text-lg font-semibold">{room.title}</p>
                        <p className="text-sm text-fg-muted mt-1">{room.description || 'Pick up where your previous study session left off.'}</p>
                      </div>
                      <History size={18} className="text-fg-subtle shrink-0" />
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs text-fg-subtle mb-5">
                      <span className="inline-flex items-center gap-2"><Users size={14} /> {room.participantCount} live</span>
                      <span className="inline-flex items-center gap-2"><Clock3 size={14} /> {room.lastJoinedAt ? formatTime(room.lastJoinedAt) : 'Recently'}</span>
                      <span className="inline-flex items-center gap-2"><BookOpen size={14} /> {room.topic || 'General'}</span>
                    </div>
                    {room.status !== 'active' ? (
                      <Button
                        type="button"
                        variant="light"
                        disabled
                        className="h-auto px-4 py-2.5 text-base disabled:opacity-60"
                      >
                        Closed
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="light"
                        onClick={() => onEnterRoom(room.id)}
                        disabled={isJoiningRoom === room.id}
                        className="h-auto px-4 py-2.5 text-base disabled:opacity-60"
                      >
                        {isJoiningRoom === room.id ? 'Joining...' : 'Rejoin room'}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-fg-muted">No room history yet. Create one or join a public room below.</p>
            )}
          </div>

          {/* Public rooms */}
          <div className="glass rounded-[32px] p-6 md:p-8">
            <div className="mb-6">
              <p className="text-xs uppercase tracking-[0.28em] text-blue-400 mb-2">Public Rooms</p>
              <h3 className="text-2xl font-display font-bold">Live rooms available right now</h3>
            </div>

            <div className="space-y-4">
              {lobby.publicRooms.length === 0 && !isLobbyLoading && (
                <p className="text-fg-muted">No public rooms right now. Be the first to create one!</p>
              )}
              {lobby.publicRooms.map((room) => (
                <div key={room.id} className="rounded-[24px] bg-white/[0.03] border border-white/8 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3 mb-2">
                      <p className="text-lg font-semibold">{room.title}</p>
                      <Badge variant="secondary" className="px-3 py-1 border-0 bg-blue-500/15 text-blue-300 text-[11px] uppercase tracking-[0.2em] font-normal">
                        {room.roomType}
                      </Badge>
                    </div>
                    <p className="text-sm text-fg-muted mb-3">{room.description || 'A live collaborative room waiting for the next participant.'}</p>
                    <div className="flex flex-wrap gap-4 text-xs text-fg-subtle">
                      <span className="inline-flex items-center gap-2"><Radio size={14} /> {room.participantCount} connected</span>
                      <span className="inline-flex items-center gap-2"><BookOpen size={14} /> {room.topic || 'General'}</span>
                      <span className="inline-flex items-center gap-2"><Sparkles size={14} /> {room.hostName || 'Nexus member'}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <Label className="flex items-center gap-2 text-xs font-normal normal-case tracking-normal text-fg-muted cursor-pointer">
                      <input
                        type="checkbox"
                        className="rounded"
                        checked={lurkModeRoomId === room.id}
                        onChange={(e) => onLurkModeChange(e.target.checked ? room.id : null)}
                      />
                      <Eye size={13} />
                      Lurk
                    </Label>
                    <Button
                      type="button"
                      variant="default"
                      onClick={() => onEnterRoom(room.id, lurkModeRoomId === room.id)}
                      disabled={isJoiningRoom === room.id}
                      className="h-auto px-5 py-3 rounded-2xl text-base disabled:opacity-60"
                    >
                      {isJoiningRoom === room.id ? 'Joining...' : 'Join room'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
