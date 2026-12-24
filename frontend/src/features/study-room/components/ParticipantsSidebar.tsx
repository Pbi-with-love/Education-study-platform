import React from 'react';
import { Users } from 'lucide-react';
import type { AuthUser, ParticipantStatus } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { STATUS_CONFIG } from '../constants';
import type { MobileTab, RoomParticipant } from '../types';

interface ParticipantsSidebarProps {
  currentUser: AuthUser;
  participants: RoomParticipant[];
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
  isLurking,
  isHost,
  myStatus,
  onSetStatus,
  isMicOn,
  isCameraOn,
  activeTab,
}) => {
  return (
    <aside className={`glass border-r border-white/10 overflow-y-auto min-w-0 ${activeTab === 'people' ? 'block' : 'hidden md:block'}`}>
      <div className="p-5 border-b border-white/10">
        <p className="text-sm font-semibold flex items-center gap-2">
          <Users size={17} className="text-blue-400" />
          Participants
        </p>
        <p className="text-xs text-fg-muted mt-1">{(isLurking ? 0 : 1) + participants.length} visible in room</p>
      </div>

      <div className="p-4 space-y-3">
        {!isLurking && (
          <div className="rounded-[22px] bg-white/[0.03] border border-white/8 p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full overflow-hidden border border-white/10">
                <img src={currentUser.avatarUrl || undefined} alt={currentUser.displayName} className="w-full h-full object-cover" />
              </div>
              <div className="min-w-0">
                <p className="font-medium truncate">{currentUser.displayName || currentUser.username}</p>
                <p className="text-xs text-fg-muted">You {isHost && <span className="text-blue-300 ml-1">· Host</span>}</p>
              </div>
            </div>
            <div className="flex gap-1.5 mt-3">
              {(Object.entries(STATUS_CONFIG) as [ParticipantStatus, typeof STATUS_CONFIG[ParticipantStatus]][]).map(([key, cfg]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={myStatus === key}
                  onClick={() => onSetStatus(key)}
                  className={`flex-1 py-2 rounded-lg text-[10px] font-medium transition-all flex flex-col items-center gap-0.5 ${
                    myStatus === key ? cfg.cls : 'bg-white/5 text-fg-subtle hover:bg-white/10 hover:text-fg-muted'
                  }`}
                >
                  <span className="text-sm">{cfg.icon}</span>
                  <span>{cfg.label}</span>
                </button>
              ))}
            </div>
            <div className="flex gap-2 mt-2 text-xs text-fg-muted">
              <Badge variant="secondary" className={`border-0 font-normal ${isMicOn ? 'bg-green-500/15 text-green-300' : 'bg-white/5 text-fg-muted'}`}>{isMicOn ? 'Mic on' : 'Mic off'}</Badge>
              <Badge variant="secondary" className={`border-0 font-normal ${isCameraOn ? 'bg-blue-500/15 text-blue-300' : 'bg-white/5 text-fg-muted'}`}>{isCameraOn ? 'Cam on' : 'Cam off'}</Badge>
            </div>
          </div>
        )}

        {participants.map((p) => {
          const statusCfg = STATUS_CONFIG[p.status] || STATUS_CONFIG.reading;
          return (
            <div key={p.socketId} className="rounded-[22px] bg-white/[0.03] border border-white/8 p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full overflow-hidden border border-white/10">
                  <img src={p.avatarUrl || undefined} alt={p.displayName || p.username} className="w-full h-full object-cover" />
                </div>
                <div className="min-w-0">
                  <p className="font-medium truncate">{p.displayName || p.username}</p>
                  <p className="text-xs text-fg-muted truncate">{p.headline || 'In session'}</p>
                </div>
              </div>
              <div className="flex gap-2 mt-3 text-xs flex-wrap">
                <Badge variant="secondary" className={`border-0 font-normal text-[11px] ${statusCfg.cls}`}>{statusCfg.icon} {statusCfg.label}</Badge>
                <Badge variant="secondary" className={`border-0 font-normal ${p.isMicOn ? 'bg-green-500/15 text-green-300' : 'bg-white/5 text-fg-muted'}`}>{p.isMicOn ? 'Mic' : 'Muted'}</Badge>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
