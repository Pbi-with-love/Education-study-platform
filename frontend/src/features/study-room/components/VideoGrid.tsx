import React from 'react';
import { Sparkles } from 'lucide-react';
import type { AuthUser, PomodoroState, RoomPhase } from '../../../types/api';
import type { RoomParticipant } from '../types';
import { VideoTile } from './VideoTile';

interface VideoGridProps {
  visible: boolean;
  isLurking: boolean;
  currentUser: AuthUser;
  bindLocalVideo: (el: HTMLVideoElement | null) => void;
  hasLocalStream: boolean;
  isCameraOn: boolean;
  isMicOn: boolean;
  roomStatusMessage: string;
  participants: RoomParticipant[];
  roomPhase: RoomPhase;
  pomodoroState: PomodoroState | null;
  formattedPomodoroTime: string;
}

export const VideoGrid: React.FC<VideoGridProps> = ({
  visible,
  isLurking,
  currentUser,
  bindLocalVideo,
  hasLocalStream,
  isCameraOn,
  isMicOn,
  roomStatusMessage,
  participants,
  roomPhase,
  pomodoroState,
  formattedPomodoroTime,
}) => {
  return (
    <div className={visible ? '' : 'hidden'}>
      <>
        {!isLurking && (
          <div className="rounded-[28px] glass overflow-hidden relative min-h-[280px]">
            <video
              ref={bindLocalVideo}
              autoPlay
              playsInline
              muted
              style={{ transform: 'scaleX(-1)' }}
              className={`w-full h-full min-h-[280px] object-cover bg-black/35 ${hasLocalStream && isCameraOn ? 'block' : 'hidden'}`}
            />
            {(!hasLocalStream || !isCameraOn) && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[radial-gradient(circle_at_top,_rgba(96,165,250,0.16),_transparent_35%)]">
                <div className="w-24 h-24 rounded-full overflow-hidden border border-white/10">
                  <img src={currentUser.avatarUrl || undefined} alt={currentUser.displayName} className="w-full h-full object-cover" />
                </div>
                <div className="text-center">
                  <p className="text-xl font-semibold">{currentUser.displayName || currentUser.username}</p>
                  <p className="text-sm text-white/45">Camera is off</p>
                </div>
              </div>
            )}
            <div className="absolute bottom-4 left-4 right-4 rounded-[20px] bg-black/40 border border-white/10 px-4 py-3 backdrop-blur-md flex items-center justify-between gap-4">
              <div>
                <p className="font-semibold">{currentUser.displayName || currentUser.username}</p>
                <p className="text-xs text-white/45">{roomStatusMessage}</p>
              </div>
              <div className="flex gap-2 text-xs">
                <span className={`px-2.5 py-1 rounded-full ${isMicOn ? 'bg-green-500/20 text-green-200' : 'bg-white/10 text-white/50'}`}>{isMicOn ? 'Mic' : 'Muted'}</span>
              </div>
            </div>
          </div>
        )}

        <div className="grid xl:grid-cols-2 gap-4">
          {participants.length > 0 ? participants.map((p) => (
            <VideoTile
              key={p.socketId}
              label={p.displayName || p.username}
              subtitle={p.headline || 'Connected live'}
              stream={p.stream}
              isCameraOn={p.isCameraOn}
              avatarUrl={p.avatarUrl}
              status={p.status}
            />
          )) : (
            <div className="xl:col-span-2 glass my-8 rounded-[28px] p-8 text-center">
              <p className="text-lg font-semibold mb-2">Waiting for others to join</p>
              <p className="text-sm text-white/45">Video tiles will appear here when participants join.</p>
            </div>
          )}
        </div>

        <div className="glass rounded-[28px] p-6">
          <div className="flex items-center gap-3 mb-4">
            <Sparkles size={18} className="text-blue-400" />
            <h4 className="font-semibold">Room insight</h4>
          </div>
          <div className="grid md:grid-cols-2 gap-3 text-sm text-white/55">
            <div className="rounded-[20px] bg-white/[0.03] border border-white/8 p-4">
              <p className="text-white/85 font-medium mb-1">Live session</p>
              <p>{(isLurking ? 0 : 1) + participants.length} connected · Phase: {roomPhase}</p>
              {pomodoroState && (
                <p className="mt-1 text-blue-300">
                  🍅 {pomodoroState.cycleType} · {formattedPomodoroTime} left
                </p>
              )}
            </div>
            <div className="rounded-[20px] bg-white/[0.03] border border-white/8 p-4">
              <p className="text-white/85 font-medium mb-1">Group status</p>
              <p>
                {participants.filter((p) => p.status === 'stuck').length > 0
                  ? `${participants.filter((p) => p.status === 'stuck').length} stuck 🆘`
                  : participants.filter((p) => p.status === 'coding').length > 0
                    ? `${participants.filter((p) => p.status === 'coding').length} coding ⌨`
                    : 'Group is reading 📖'}
              </p>
            </div>
          </div>
        </div>
      </>
    </div>
  );
};
