import React, { useEffect, useRef } from 'react';
import { Mic, MicOff } from 'lucide-react';
import type { ParticipantStatus } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { resolveStudyPresence } from '../state/presence';
import { useIsOlderTab } from '../state/RoomProvider';
import type { StudyPresence } from '../types';
import { PresenceBadge } from './presence/PresenceBadge';

interface TileFrameProps {
  name: string;
  avatarUrl: string | null;
  showAvatar: boolean;
  activity?: string;
  video: React.ReactNode;
  /** The right end of the name bar. */
  children: React.ReactNode;
}

/** My tile and the others': the avatar is centred above a name bar of one height. */
export const TileFrame: React.FC<TileFrameProps> = ({
  name,
  avatarUrl,
  showAvatar,
  activity,
  video,
  children,
}) => (
  <div
    data-slot="video-tile"
    className="relative aspect-video rounded-2xl overflow-hidden bg-surface-2 border border-line"
  >
    {video}
    {showAvatar && (
      <div className="absolute inset-x-0 top-0 bottom-10 flex flex-col items-center justify-center gap-1 bg-surface-2 p-2">
        <div className="h-1/2 max-h-20 aspect-square rounded-full overflow-hidden bg-surface-3 border border-line shrink-0">
          <img src={avatarUrl || undefined} alt={name} className="size-full object-cover" />
        </div>
        <p className="text-xs text-fg-muted">Camera is off</p>
      </div>
    )}
    {activity && (
      <div className="pointer-events-none absolute top-2 left-2 right-2 flex">
        <span
          title={activity}
          className="max-w-full truncate rounded-full bg-scrim px-2 py-1 text-xs font-normal text-fg"
        >
          {activity}
        </span>
      </div>
    )}
    <div className="absolute bottom-0 inset-x-0 h-10 bg-scrim px-3 flex items-center justify-between gap-2">
      <p className="min-w-0 flex-1 text-sm font-bold text-fg truncate" title={name}>
        {name}
      </p>
      <div className="shrink-0 flex items-center gap-2">{children}</div>
    </div>
  </div>
);

interface VideoTileProps {
  label: string;
  stream?: MediaStream | null;
  muted?: boolean;
  isCameraOn?: boolean;
  isMicOn?: boolean;
  avatarUrl: string | null;
  status: ParticipantStatus;
  studyPresence?: StudyPresence;
  connected?: boolean;
}

export const VideoTile: React.FC<VideoTileProps> = ({
  label,
  stream,
  muted = false,
  isCameraOn = true,
  isMicOn = false,
  avatarUrl,
  status,
  studyPresence,
  connected = true,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // Only the newest tab of a person plays sound.
  const isOlderTab = useIsOlderTab();

  useEffect(() => {
    if (!videoRef.current) return;
    videoRef.current.srcObject = stream || null;
  }, [stream]);

  const presence = resolveStudyPresence({ status, studyPresence });

  return (
    <TileFrame
      name={label}
      avatarUrl={avatarUrl}
      showAvatar={!stream || !isCameraOn}
      activity={connected ? presence.activity : undefined}
      video={
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={muted || isOlderTab}
          className={`size-full object-cover bg-surface ${stream && isCameraOn ? 'block' : 'hidden'}`}
        />
      }
    >
      {connected ? (
        <PresenceBadge availability={presence.availability} />
      ) : (
        <Badge variant="warning" className="whitespace-nowrap">
          Reconnecting...
        </Badge>
      )}
      {isMicOn ? (
        <Mic size={16} className="text-fg" role="img" aria-label="Mic on" />
      ) : (
        <MicOff size={16} className="text-fg-subtle" role="img" aria-label="Muted" />
      )}
      <span
        className={`size-2 rounded-full shrink-0 ${stream ? 'bg-success' : 'bg-surface-3'}`}
        aria-hidden="true"
      />
    </TileFrame>
  );
};
