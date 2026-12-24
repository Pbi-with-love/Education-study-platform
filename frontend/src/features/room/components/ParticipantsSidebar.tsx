import React from 'react';
import { Mic, MicOff, Users, Video, VideoOff } from 'lucide-react';
import type { AuthUser, ParticipantStatus } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { STATUS_CONFIG } from '../constants';
import type { MobileTab, RoomParticipant } from '../types';

interface ParticipantsSidebarProps {
  currentUser: AuthUser;
  participants: RoomParticipant[];
  visibleCount: number;
  isLurking: boolean;
  isHost: boolean;
  myStatus: ParticipantStatus;
  onSetStatus: (status: ParticipantStatus) => void;
  isMicOn: boolean;
  isCameraOn: boolean;
  activeTab: MobileTab;
}

export const ParticipantsSidebar: React.FC<ParticipantsSidebarProps> = ({
  currentUser,
  participants,
  visibleCount,
  isLurking,
  isHost,
  myStatus,
  onSetStatus,
  isMicOn,
  isCameraOn,
  activeTab,
}) => {
  const selfName = currentUser.displayName || currentUser.username;

  return (
    <aside
      className={`bg-surface-1 lg:border-r border-line flex flex-col min-h-0 min-w-0 overflow-hidden ${
        activeTab === 'people' ? 'flex' : 'hidden lg:flex'
      }`}
    >
      <div className="shrink-0 p-4 border-b border-line">
        <p className="text-base font-bold text-fg flex items-center gap-2">
          <Users size={18} className="text-accent shrink-0" aria-hidden="true" />
          Participants
        </p>
        <p className="text-xs text-fg-muted mt-1">{visibleCount} visible in room</p>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-line px-4">
        {!isLurking && (
          <div className="py-4 space-y-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="size-10 shrink-0 rounded-full overflow-hidden bg-surface-3 border border-line">
                <img
                  src={currentUser.avatarUrl || undefined}
                  alt={selfName}
                  className="size-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-fg truncate" title={selfName}>
                  {selfName}
                </p>
                <p className="text-xs text-fg-muted truncate">
                  You {isHost && <span className="text-primary ml-1">· Host</span>}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(Object.entries(STATUS_CONFIG) as [ParticipantStatus, typeof STATUS_CONFIG[ParticipantStatus]][]).map(
                ([key, cfg]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={myStatus === key}
                    onClick={() => onSetStatus(key)}
                    className={`min-h-11 px-1 py-1 rounded-xl text-xs font-bold flex flex-col items-center justify-center gap-1 border ${
                      myStatus === key
                        ? 'bg-surface-3 border-control text-fg hover:bg-surface-3-hover active:bg-surface-3-active'
                        : 'bg-surface-2 border-transparent text-fg-muted hover:bg-surface-2-hover hover:text-fg active:bg-surface-1'
                    }`}
                  >
                    <span aria-hidden="true">{cfg.icon}</span>
                    <span>{cfg.label}</span>
                  </button>
                ),
              )}
            </div>

            <div className="flex items-center gap-4 text-xs">
              <span className={`inline-flex items-center gap-1 ${isMicOn ? 'text-fg' : 'text-fg-subtle'}`}>
                {isMicOn ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
                {isMicOn ? 'Mic on' : 'Mic off'}
              </span>
              <span className={`inline-flex items-center gap-1 ${isCameraOn ? 'text-fg' : 'text-fg-subtle'}`}>
                {isCameraOn ? <Video size={16} aria-hidden="true" /> : <VideoOff size={16} aria-hidden="true" />}
                {isCameraOn ? 'Cam on' : 'Cam off'}
              </span>
            </div>
          </div>
        )}

        {participants.map((p) => {
          const statusCfg = STATUS_CONFIG[p.status] || STATUS_CONFIG.reading;
          const name = p.displayName || p.username;
          return (
            <div key={p.userId} className="py-4 space-y-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="size-10 shrink-0 rounded-full overflow-hidden bg-surface-3 border border-line">
                  <img
                    src={p.avatarUrl || undefined}
                    alt={name}
                    className="size-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-fg truncate" title={name}>
                    {name}
                  </p>
                  <p className="text-xs text-fg-muted truncate">{p.headline || 'In session'}</p>
                </div>
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                {p.connected ? (
                  <Badge variant={statusCfg.variant}>
                    {statusCfg.icon} {statusCfg.label}
                  </Badge>
                ) : (
                  <Badge variant="warning">Reconnecting...</Badge>
                )}
                <span className={`inline-flex items-center gap-1 text-xs ${p.isMicOn ? 'text-fg' : 'text-fg-subtle'}`}>
                  {p.isMicOn ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
                  {p.isMicOn ? 'Mic' : 'Muted'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
