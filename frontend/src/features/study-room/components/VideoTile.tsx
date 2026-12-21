import React, { useEffect, useRef } from 'react';
import type { ParticipantStatus } from '../../../types/api';
import { STATUS_CONFIG } from '../constants';

interface VideoTileProps {
  label: string;
  subtitle: string;
  stream?: MediaStream | null;
  muted?: boolean;
  isCameraOn?: boolean;
  avatarUrl: string | null;
  status: ParticipantStatus;
}

export const VideoTile: React.FC<VideoTileProps> = ({
  label,
  subtitle,
  stream,
  muted = false,
  isCameraOn = true,
  avatarUrl,
  status,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!videoRef.current) return;
    videoRef.current.srcObject = stream || null;
  }, [stream]);

  const statusCfg = STATUS_CONFIG[status] || STATUS_CONFIG.reading;

  return (
    <div className="glass rounded-[28px] overflow-hidden relative min-h-[220px]">
      <div className="absolute inset-0 bg-gradient-to-br from-blue-500/10 via-transparent to-purple-500/10 pointer-events-none" />
      {stream && isCameraOn ? (
        <video ref={videoRef} autoPlay playsInline muted={muted} className="w-full h-full object-cover bg-black/40" />
      ) : (
        <div className="h-full min-h-[220px] flex flex-col items-center justify-center gap-4 bg-[radial-gradient(circle_at_top,_rgba(96,165,250,0.16),_transparent_35%)]">
          <div className="w-20 h-20 rounded-full overflow-hidden border border-white/10 bg-white/5">
            <img src={avatarUrl || undefined} alt={label} className="w-full h-full object-cover" />
          </div>
          <div className="text-center">
            <p className="font-semibold">{label}</p>
            <p className="text-xs text-fg-muted">{subtitle}</p>
          </div>
        </div>
      )}
      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-3 rounded-2xl bg-black/45 border border-white/10 px-3 py-2 backdrop-blur-md">
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate">{label}</p>
          <p className="text-[11px] text-fg-muted truncate">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`px-2 py-0.5 rounded-full text-[10px] ${statusCfg.cls}`}>{statusCfg.icon} {statusCfg.label}</span>
          <div className={`w-2.5 h-2.5 rounded-full ${stream ? 'bg-green-400' : 'bg-white/20'}`} />
        </div>
      </div>
    </div>
  );
};
