import React from 'react';
import { Mic, MicOff, Sparkles } from 'lucide-react';
import type { AuthUser, PomodoroState, RoomPhase } from '@nexus/contracts';
import { Card } from '../../../components/ui/card';
import type { RoomParticipant } from '../types';
import { timerName } from '../state/rhythm';
import { VideoTile } from './VideoTile';

interface VideoGridProps {
  isLurking: boolean;
  currentUser: AuthUser;
  bindLocalVideo: (el: HTMLVideoElement | null) => void;
  hasLocalStream: boolean;
  isCameraOn: boolean;
  isMicOn: boolean;
  roomStatusMessage: string;
  participants: RoomParticipant[];
  connectedCount: number;
  roomPhase: RoomPhase | null;
  pomodoroState: PomodoroState | null;
  formattedPomodoroTime: string;
}

export const VideoGrid: React.FC<VideoGridProps> = ({
  isLurking,
  currentUser,
  bindLocalVideo,
  hasLocalStream,
  isCameraOn,
  isMicOn,
  roomStatusMessage,
  participants,
  connectedCount,
  roomPhase,
  pomodoroState,
  formattedPomodoroTime,
}) => {
  const totalTiles = (isLurking ? 0 : 1) + participants.length;
  const gridClass =
    totalTiles <= 1
      ? 'grid grid-cols-1 gap-4 max-w-[640px]'
      : totalTiles <= 4
        ? 'grid grid-cols-1 @[560px]:grid-cols-2 gap-4'
        : 'grid grid-cols-1 @[440px]:grid-cols-2 @[840px]:grid-cols-3 gap-4';

  const selfName = currentUser.displayName || currentUser.username;

  return (
    <div className="@container space-y-4">
      {totalTiles > 0 && (
        <div className={gridClass}>
          {!isLurking && (
            <div
              data-slot="video-tile"
              className="relative aspect-video rounded-2xl overflow-hidden bg-surface-2 border border-line"
            >
              <video
                ref={bindLocalVideo}
                autoPlay
                playsInline
                muted
                style={{ transform: 'scaleX(-1)' }}
                className={`size-full object-cover bg-surface ${hasLocalStream && isCameraOn ? 'block' : 'hidden'}`}
              />
              {(!hasLocalStream || !isCameraOn) && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface-2 p-4">
                  <div className="size-20 rounded-full overflow-hidden bg-surface-3 border border-line shrink-0">
                    <img
                      src={currentUser.avatarUrl || undefined}
                      alt={selfName}
                      className="size-full object-cover"
                    />
                  </div>
                  <p className="text-xs text-fg-muted">Camera is off</p>
                </div>
              )}
              <div className="absolute bottom-0 inset-x-0 bg-scrim px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-fg truncate" title={selfName}>
                    {selfName}
                  </p>
                  <p className="text-xs text-fg-muted line-clamp-2">{roomStatusMessage}</p>
                </div>
                <div className="shrink-0">
                  <span className={`inline-flex items-center gap-1 text-xs ${isMicOn ? 'text-fg' : 'text-fg-subtle'}`}>
                    {isMicOn ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
                    {isMicOn ? 'Mic' : 'Muted'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {participants.map((p) => (
            <VideoTile
              key={p.userId}
              label={p.displayName || p.username}
              stream={p.stream}
              isCameraOn={p.isCameraOn}
              isMicOn={p.isMicOn}
              avatarUrl={p.avatarUrl}
              status={p.status}
              connected={p.connected}
            />
          ))}
        </div>
      )}

      {participants.length === 0 && (
        <Card className="p-4 max-w-[640px]">
          <p className="text-base font-bold text-fg">Waiting for others to join</p>
          <p className="text-sm text-fg-muted mt-1">Video tiles will appear here when participants join.</p>
        </Card>
      )}

      <Card className="space-y-3">
        <h4 className="text-base font-bold text-fg flex items-center gap-2">
          <Sparkles size={18} className="text-accent shrink-0" aria-hidden="true" />
          Room insight
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm text-fg-muted">
          <div className="space-y-1">
            <p className="text-sm font-bold text-fg">Live session</p>
            <p>
              {roomPhase
                ? `${connectedCount} connected · Phase: ${roomPhase}`
                : `${connectedCount} connected`}
            </p>
            {pomodoroState && (
              <p className="text-primary">
                {timerName(pomodoroState.cycleType)} · {formattedPomodoroTime} left
              </p>
            )}
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-fg">Group status</p>
            <p>
              {participants.filter((p) => p.status === 'stuck').length > 0
                ? `${participants.filter((p) => p.status === 'stuck').length} stuck 🆘`
                : participants.filter((p) => p.status === 'coding').length > 0
                  ? `${participants.filter((p) => p.status === 'coding').length} coding ⌨`
                  : 'Group is reading 📖'}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
};
