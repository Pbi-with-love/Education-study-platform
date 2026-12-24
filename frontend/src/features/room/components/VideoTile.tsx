import React, { useEffect, useRef } from 'react';
import { Mic, MicOff } from 'lucide-react';
import type { ParticipantStatus } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { STATUS_CONFIG } from '../constants';
import { useIsOlderTab } from '../state/RoomProvider';

interface VideoTileProps {
  label: string;
  stream?: MediaStream | null;
  muted?: boolean;
  isCameraOn?: boolean;
  isMicOn?: boolean;
  avatarUrl: string | null;
  status: ParticipantStatus;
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
  connected = true,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // Only the newest tab of a person plays sound.
  const isOlderTab = useIsOlderTab();

  useEffect(() => {
    if (!videoRef.current) return;
    videoRef.current.srcObject = stream || null;
  }, [stream]);

  const statusCfg = STATUS_CONFIG[status] || STATUS_CONFIG.reading;

  return (
    <div
      data-slot="video-tile"
      className="relative aspect-video rounded-2xl overflow-hidden bg-surface-2 border border-line"
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted || isOlderTab}
        className={`size-full object-cover bg-surface ${stream && isCameraOn ? 'block' : 'hidden'}`}
      />
      {(!stream || !isCameraOn) && (
        <div className="absolute inset-0 flex items-center justify-center bg-surface-2 p-4">
          <div className="size-20 rounded-full overflow-hidden bg-surface-3 border border-line shrink-0">
            <img src={avatarUrl || undefined} alt={label} className="size-full object-cover" />
          </div>
        </div>
      )}
      <div className="absolute bottom-0 inset-x-0 bg-scrim px-3 py-2 flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-fg truncate" title={label}>
            {label}
          </p>
        </div>
        <div className="shrink-0 flex items-center gap-2">
          {connected ? (
            <Badge variant={statusCfg.variant} className="whitespace-nowrap">
              {statusCfg.icon} {statusCfg.label}
            </Badge>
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
        </div>
      </div>
    </div>
  );
};
