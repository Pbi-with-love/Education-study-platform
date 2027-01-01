import React, { useState } from 'react';
import { Mic, MicOff, User } from 'lucide-react';
import { getAvatarInitials } from './callRules';
import type { CallTileParticipant } from './types';

interface CallTileProps {
  participant: CallTileParticipant;
  compact?: boolean;
}

interface CallAvatarProps {
  name: string;
  avatarUrl?: string | null;
  compact?: boolean;
}

const CallAvatar: React.FC<CallAvatarProps> = ({ name, avatarUrl, compact = false }) => {
  const normalizedUrl = avatarUrl?.trim() || null;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = normalizedUrl !== null && failedUrl !== normalizedUrl;
  const initials = showImage ? '' : getAvatarInitials(name);

  return (
    <div
      className={`${
        compact ? 'size-10' : 'size-16'
      } rounded-full bg-surface-3 border border-line overflow-hidden shrink-0 flex items-center justify-center`}
    >
      {showImage ? (
        <img
          src={normalizedUrl}
          alt={name}
          onError={() => setFailedUrl(normalizedUrl)}
          className="size-full object-cover"
        />
      ) : initials ? (
        <span className={`${compact ? 'text-xs' : 'text-base'} font-bold text-fg select-none`}>
          {initials}
        </span>
      ) : (
        <User size={compact ? 16 : 20} className="text-fg-muted" aria-hidden="true" />
      )}
    </div>
  );
};

export const CallTile: React.FC<CallTileProps> = ({ participant, compact = false }) => {
  const showVideo = participant.isCameraOn && Boolean(participant.videoNode);

  return (
    <div
      data-slot="call-video-tile"
      className="relative aspect-video rounded-2xl bg-surface-2 border border-line overflow-hidden min-w-0"
    >
      {showVideo ? (
        <div className={`absolute inset-x-0 top-0 ${compact ? 'bottom-8' : 'bottom-10'} overflow-hidden`}>
          {participant.videoNode}
        </div>
      ) : (
        <div
          className={`absolute inset-x-0 top-0 ${
            compact ? 'bottom-8 p-1' : 'bottom-10 p-2'
          } flex items-center justify-center bg-surface-2`}
        >
          <CallAvatar
            name={participant.displayName}
            avatarUrl={participant.avatarUrl}
            compact={compact}
          />
        </div>
      )}

      {participant.connected === false && (
        <span className="absolute top-2 right-2 rounded-full bg-warning-tint px-2 py-1 text-xs text-warning">
          Reconnecting
        </span>
      )}

      <div
        className={`absolute bottom-0 inset-x-0 ${
          compact ? 'h-8 px-2 gap-1' : 'h-10 px-3 gap-2'
        } bg-scrim flex items-center justify-between min-w-0`}
      >
        <span
          className={`min-w-0 flex-1 truncate ${
            compact ? 'text-xs' : 'text-sm'
          } font-bold text-fg`}
          title={participant.displayName}
        >
          {participant.displayName}
        </span>
        <span
          className={`shrink-0 inline-flex items-center gap-1 text-xs whitespace-nowrap ${
            participant.isMicOn ? 'text-fg' : 'text-fg-muted'
          }`}
        >
          {participant.isMicOn ? (
            <>
              <Mic size={compact ? 12 : 14} className="shrink-0" aria-hidden="true" />
              <span>Mic on</span>
            </>
          ) : (
            <>
              <MicOff size={compact ? 12 : 14} className="shrink-0" aria-hidden="true" />
              <span>Mic off</span>
            </>
          )}
        </span>
      </div>
    </div>
  );
};
