import React from 'react';
import {
  CircleX,
  Eye,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  StopCircle,
  Timer,
  Video,
  VideoOff,
} from 'lucide-react';
import type { PomodoroCycleType, PomodoroState, Room, RoomPhase } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu';
import { PHASES, PHASE_COLORS, PHASE_DESCRIPTIONS, POMODORO_PRESETS } from '../constants';

interface RoomHeaderProps {
  room: Room;
  roomPhase: RoomPhase;
  isLurking: boolean;
  isHost: boolean;
  pomodoroState: PomodoroState | null;
  formattedPomodoroTime: string;
  showPomodoroMenu: boolean;
  onPomodoroMenuOpenChange: (open: boolean) => void;
  onStartPomodoro: (cycleType: PomodoroCycleType, durationMinutes: number) => void;
  onTogglePomodoro: () => void;
  onCancelPomodoro: () => void;
  onSetPhase: (phase: RoomPhase) => void;
  isMicOn: boolean;
  isCameraOn: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  isClosingRoom: boolean;
  onCloseRoom: () => void;
  onLeaveRoom: () => void;
}

export const RoomHeader: React.FC<RoomHeaderProps> = ({
  room,
  roomPhase,
  isLurking,
  isHost,
  pomodoroState,
  formattedPomodoroTime,
  showPomodoroMenu,
  onPomodoroMenuOpenChange,
  onStartPomodoro,
  onTogglePomodoro,
  onCancelPomodoro,
  onSetPhase,
  isMicOn,
  isCameraOn,
  onToggleMic,
  onToggleCamera,
  isClosingRoom,
  onCloseRoom,
  onLeaveRoom,
}) => {
  return (
    <>
      <div className="shrink-0 glass border-b border-white/10 px-4 md:px-6 py-3 flex items-center justify-between gap-4 flex-wrap">
        <div className="min-w-0 flex items-center gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-0.5">
              <Badge variant="outline" className={`text-[10px] uppercase tracking-[0.22em] font-normal ${PHASE_COLORS[roomPhase]}`}>
                {roomPhase}
              </Badge>
              {isLurking && (
                <Badge variant="secondary" className="border-0 text-fg-muted text-[10px] uppercase tracking-wider font-normal">
                  <Eye size={10} className="inline mr-1" />Lurking
                </Badge>
              )}
              <span className="text-[11px] text-fg-muted hidden md:inline">{room.topic || 'General study'}</span>
            </div>
            <h3 className="font-semibold truncate">{room.title}</h3>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {pomodoroState && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 text-sm">
              <Timer size={14} className={pomodoroState.cycleType === 'focus' ? 'text-blue-400' : 'text-green-400'} />
              <span className="font-mono font-semibold tabular-nums">{formattedPomodoroTime}</span>
              <span className="text-fg-subtle text-[11px] hidden md:inline">{pomodoroState.cycleType}</span>
              {isHost && (
                <button
                  type="button"
                  aria-label={pomodoroState.status === 'running' ? 'Pause Pomodoro' : 'Resume Pomodoro'}
                  onClick={onTogglePomodoro}
                  className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-xl text-fg-muted hover:text-fg transition-colors ml-1"
                >
                  {pomodoroState.status === 'running' ? <Pause size={13} /> : <Play size={13} />}
                </button>
              )}
              {isHost && (
                <button
                  type="button"
                  aria-label="Cancel Pomodoro"
                  onClick={onCancelPomodoro}
                  className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-xl text-fg-subtle hover:text-red-300 transition-colors"
                >
                  <StopCircle size={13} />
                </button>
              )}
            </div>
          )}

          {isHost && !pomodoroState && (
            <DropdownMenu modal={false} open={showPomodoroMenu} onOpenChange={onPomodoroMenuOpenChange}>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  aria-label="Start Pomodoro"
                  title="Start Pomodoro"
                  className="size-auto p-2.5 rounded-xl bg-white/5 border-0 text-fg-muted hover:bg-white/10 transition-colors"
                >
                  <Timer size={17} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="space-y-1">
                <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-fg-muted px-2 py-0 mb-2 font-normal">
                  Start timer
                </DropdownMenuLabel>
                {POMODORO_PRESETS.map(([type, mins, label]) => (
                  <DropdownMenuItem key={type} onSelect={() => onStartPomodoro(type, mins)}>
                    {label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {isHost && (
            <div className="flex gap-1 rounded-xl bg-white/5 p-1">
              {PHASES.map((ph) => (
                <button
                  key={ph}
                  type="button"
                  aria-pressed={roomPhase === ph}
                  onClick={() => onSetPhase(ph)}
                  className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors ${
                    roomPhase === ph ? 'bg-blue-500/30 text-blue-200' : 'text-fg-subtle hover:text-fg-muted'
                  }`}
                >
                  {ph}
                </button>
              ))}
            </div>
          )}

          {!isLurking && (
            <>
              <button
                type="button"
                aria-label={isMicOn ? 'Mute microphone' : 'Unmute microphone'}
                onClick={onToggleMic}
                className={`min-w-11 min-h-11 inline-flex items-center justify-center rounded-xl transition-colors ${isMicOn ? 'bg-white/5 text-white/75 hover:bg-white/10' : 'bg-red-500/15 text-red-300 hover:bg-red-500/20'}`}
              >
                {isMicOn ? <Mic size={18} /> : <MicOff size={18} />}
              </button>
              <button
                type="button"
                aria-label={isCameraOn ? 'Turn camera off' : 'Turn camera on'}
                onClick={onToggleCamera}
                className={`min-w-11 min-h-11 inline-flex items-center justify-center rounded-xl transition-colors ${isCameraOn ? 'bg-white/5 text-white/75 hover:bg-white/10' : 'bg-red-500/15 text-red-300 hover:bg-red-500/20'}`}
              >
                {isCameraOn ? <Video size={18} /> : <VideoOff size={18} />}
              </button>
              <button
                type="button"
                aria-label="Share screen"
                className="hidden md:inline-flex p-2.5 rounded-xl bg-white/5 text-fg-muted hover:bg-white/10 transition-colors"
              >
                <Monitor size={18} />
              </button>
            </>
          )}

          {isHost && (
            <Button
              type="button"
              variant="secondary"
              onClick={onCloseRoom}
              disabled={isClosingRoom}
              className="h-auto px-3 py-2.5 rounded-xl border-0 text-white/70 disabled:opacity-60"
            >
              <CircleX size={16} />
              <span className="sr-only md:not-sr-only">{isClosingRoom ? 'Closing...' : 'Close'}</span>
            </Button>
          )}
          <Button
            type="button"
            variant="destructive"
            onClick={onLeaveRoom}
            className="h-auto px-3 py-2.5 rounded-xl"
          >
            Leave
          </Button>
        </div>
      </div>

      {/* Phase info strip */}
      <div className={`shrink-0 px-4 md:px-6 py-2 text-xs flex items-center gap-2 border-b border-white/5 ${PHASE_COLORS[roomPhase]}`}>
        <span className="font-semibold uppercase tracking-wider">{roomPhase}</span>
        <span className="text-fg-muted">·</span>
        <span className="text-fg-muted">{PHASE_DESCRIPTIONS[roomPhase]}</span>
      </div>
    </>
  );
};
