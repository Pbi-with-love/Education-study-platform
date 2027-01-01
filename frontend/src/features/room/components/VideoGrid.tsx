import React from 'react';
import { Mic, MicOff, Sparkles } from 'lucide-react';
import type { AuthUser, PomodoroState, RoomPhase } from '@nexus/contracts';
import { Card } from '../../../components/ui/card';
import { PHASE_NAMES } from '../constants';
import { buildGroupStatusSummary } from '../state/presence';
import { timerName } from '../state/rhythm';
import type { RoomParticipant, StudyPresence } from '../types';
import { PresenceBadge } from './presence/PresenceBadge';
import { TileFrame, VideoTile } from './VideoTile';

interface VideoGridProps {
  isLurking: boolean;
  currentUser: AuthUser;
  bindLocalVideo: (el: HTMLVideoElement | null) => void;
  hasLocalStream: boolean;
  isCameraOn: boolean;
  isMicOn: boolean;
  myPresence?: StudyPresence;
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
  myPresence,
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
  const selfPresence = myPresence ?? { availability: 'focusing' as const };
  const statusSummary = buildGroupStatusSummary(participants);

  return (
    <div className="@container space-y-4">
      {totalTiles > 0 && (
        <div className={gridClass}>
          {!isLurking && (
            <TileFrame
              name={selfName}
              avatarUrl={currentUser.avatarUrl}
              showAvatar={!hasLocalStream || !isCameraOn}
              activity={selfPresence.activity}
              video={
                <video
                  ref={bindLocalVideo}
                  autoPlay
                  playsInline
                  muted
                  style={{ transform: 'scaleX(-1)' }}
                  className={`size-full object-cover bg-surface ${hasLocalStream && isCameraOn ? 'block' : 'hidden'}`}
                />
              }
            >
              <PresenceBadge availability={selfPresence.availability} />
              <span className={`inline-flex items-center gap-1 text-xs ${isMicOn ? 'text-fg' : 'text-fg-subtle'}`}>
                {isMicOn ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
                {isMicOn ? 'Mic' : 'Muted'}
              </span>
            </TileFrame>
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
              studyPresence={p.studyPresence}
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
            <p>{connectedCount} connected</p>
            <p>{roomPhase ? `Phase: ${PHASE_NAMES[roomPhase]}` : 'Chill room, no phases'}</p>
            {pomodoroState && (
              <p className="text-primary">
                {timerName(pomodoroState.cycleType)}, {formattedPomodoroTime}{' '}
                {pomodoroState.status === 'paused' ? 'paused' : 'left'}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-fg">Group status</p>
            <p>{statusSummary}</p>
          </div>
        </div>
      </Card>
    </div>
  );
};
