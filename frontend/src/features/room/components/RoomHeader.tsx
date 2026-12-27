import React from 'react';
import {
  CircleX,
  Eye,
  Mic,
  MicOff,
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
import {
  BREAK_OPEN_TEXT,
  PHASES,
  PHASE_COLORS,
  PHASE_DESCRIPTIONS,
  PHASE_NAMES,
  POMODORO_PRESETS,
} from '../constants';
import { isBreakLive, timerName } from '../state/rhythm';
import { useRoom } from '../state/RoomProvider';
import { FocusSwitch } from './focus/FocusSwitch';
import { RoomActions } from './RoomActions';

interface RoomHeaderProps {
  room: Room;
  roomPhase: RoomPhase | null;
  isLurking: boolean;
  isHost: boolean;
  canControl: boolean;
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
  isStaff: boolean;
  titleRef?: React.RefObject<HTMLHeadingElement | null>;
  onOpenInvite: (triggerEl?: HTMLButtonElement | null) => void;
  onOpenManage: (triggerEl?: HTMLButtonElement | null) => void;
}

export const RoomHeader: React.FC<RoomHeaderProps> = ({
  room,
  roomPhase,
  isLurking,
  isHost,
  canControl,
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
  isStaff,
  titleRef,
  onOpenInvite,
  onOpenManage,
}) => {
  const { viewerCount, isOlderTab, focusEnabled, setFocusEnabled } = useRoom();
  const topic = room.topic || 'General study';
  const description = isBreakLive(pomodoroState)
    ? BREAK_OPEN_TEXT
    : roomPhase
      ? PHASE_DESCRIPTIONS[roomPhase]
      : null;

  const timerColorClass =
    pomodoroState?.status === 'paused'
      ? 'text-fg-muted'
      : pomodoroState?.cycleType === 'focus'
        ? 'text-timer-focus'
        : 'text-timer-break';

  const mediaToggleClass = (isOn: boolean) =>
    `size-11 rounded-xl inline-flex items-center justify-center disabled:opacity-60 disabled:cursor-not-allowed ${
      isOn
        ? 'bg-surface-2 border border-control text-fg hover:bg-surface-2-hover hover:border-fg-muted active:bg-surface-2-active'
        : 'bg-danger-tint text-danger hover:bg-danger hover:text-primary-ink active:bg-danger-active active:text-primary-ink'
    }`;

  return (
    <div className="shrink-0 bg-surface-1 border-b border-line">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)] items-center gap-x-2 sm:gap-x-4 gap-y-2 min-[375px]:gap-y-1 lg:gap-y-2 px-4 lg:px-6 py-1 lg:py-3 border-b border-line">
        <div className="col-start-1 row-start-1 min-w-0">
          <h3
            ref={titleRef}
            tabIndex={-1}
            className="text-base font-bold text-fg line-clamp-2 lg:line-clamp-none lg:truncate focus:outline-none"
            title={room.title}
          >
            {room.title}
          </h3>
          <div className="flex flex-wrap lg:flex-nowrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted min-w-0">
            {isLurking && (
              <Badge variant="neutral">
                <Eye size={14} aria-hidden="true" />
                Watching
              </Badge>
            )}
            {viewerCount > 0 && (
              <>
                <span className="min-w-0 max-w-full lg:shrink-0">
                  {viewerCount === 1 ? '1 person is watching' : `${viewerCount} people are watching`}
                </span>
                <span aria-hidden="true" className="hidden lg:inline shrink-0">
                  ·
                </span>
              </>
            )}
            <span className="min-w-0 max-w-full truncate" title={topic}>
              {topic}
            </span>
          </div>
        </div>

        {(pomodoroState || canControl) && (
          <div className="col-span-2 row-start-2 min-[375px]:col-span-1 min-[375px]:col-start-1 lg:col-start-2 lg:row-start-1 lg:justify-self-center flex items-center min-w-0">
            {pomodoroState ? (
              <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                <Timer size={20} className={`hidden sm:block ${timerColorClass} shrink-0`} aria-hidden="true" />
                <span className="inline-flex flex-col xl:flex-row xl:items-baseline xl:gap-2 leading-none">
                  <span className={`font-mono text-2xl font-bold tabular-nums min-w-[72px] ${timerColorClass}`}>
                    {formattedPomodoroTime}
                  </span>
                  <span className="text-xs text-fg-muted leading-tight">{timerName(pomodoroState.cycleType)}</span>
                </span>
                {canControl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={pomodoroState.status === 'running' ? 'Pause Pomodoro' : 'Resume Pomodoro'}
                    title={pomodoroState.status === 'running' ? 'Pause Pomodoro' : 'Resume Pomodoro'}
                    onClick={onTogglePomodoro}
                  >
                    {pomodoroState.status === 'running' ? <Pause size={18} /> : <Play size={18} />}
                  </Button>
                )}
                {canControl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Cancel Pomodoro"
                    title="Cancel Pomodoro"
                    onClick={onCancelPomodoro}
                  >
                    <StopCircle size={18} />
                  </Button>
                )}
              </div>
            ) : (
              canControl && (
                <DropdownMenu modal={false} open={showPomodoroMenu} onOpenChange={onPomodoroMenuOpenChange}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      aria-label="Start Pomodoro"
                      title="Start Pomodoro"
                    >
                      <Timer size={20} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" sideOffset={8} collisionPadding={16}>
                    {[
                      { heading: 'Start timer', presets: POMODORO_PRESETS.slice(0, 3), divider: false },
                      { heading: 'Longer focus', presets: POMODORO_PRESETS.slice(3), divider: true },
                    ].map(({ heading, presets, divider }) => (
                      <React.Fragment key={heading}>
                        <DropdownMenuLabel
                          className={
                            divider
                              ? 'text-xs font-bold text-fg-muted px-2 py-2 border-t border-line mt-1 pt-2'
                              : 'text-xs font-bold text-fg-muted px-2 py-2'
                          }
                        >
                          {heading}
                        </DropdownMenuLabel>
                        {presets.map(([type, mins, label]) => (
                          <DropdownMenuItem
                            key={`${type}-${mins}`}
                            onSelect={() => onStartPomodoro(type, mins)}
                            onKeyDown={(event) => {
                              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                              const menu = event.currentTarget.closest('[role="menu"]');
                              if (!menu) return;
                              const items = Array.from(
                                menu.querySelectorAll<HTMLElement>(
                                  '[role="menuitem"]:not([data-disabled])',
                                ),
                              );
                              const idx = items.indexOf(event.currentTarget);
                              if (idx === -1 || items.length === 0) return;
                              event.preventDefault();
                              const delta = event.key === 'ArrowDown' ? 1 : -1;
                              items[(idx + delta + items.length) % items.length]?.focus();
                            }}
                          >
                            {label}
                          </DropdownMenuItem>
                        ))}
                      </React.Fragment>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )
            )}
          </div>
        )}

        <div className="contents lg:col-start-3 lg:row-start-1 lg:justify-self-end lg:flex lg:items-center lg:justify-end lg:gap-4">
          {!isLurking && (
            <div className="col-span-2 row-start-3 min-[375px]:col-span-1 min-[375px]:col-start-2 min-[375px]:row-start-2 flex items-center justify-end gap-2 sm:gap-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={isMicOn ? 'Mute microphone' : 'Unmute microphone'}
                  title={isMicOn ? 'Mute microphone' : 'Unmute microphone'}
                  onClick={onToggleMic}
                  disabled={isOlderTab}
                  aria-describedby={isOlderTab ? 'older-tab-line' : undefined}
                  className={mediaToggleClass(isMicOn)}
                >
                  {isMicOn ? <Mic size={20} /> : <MicOff size={20} />}
                </button>
                <button
                  type="button"
                  aria-label={isCameraOn ? 'Turn camera off' : 'Turn camera on'}
                  title={isCameraOn ? 'Turn camera off' : 'Turn camera on'}
                  onClick={onToggleCamera}
                  disabled={isOlderTab}
                  aria-describedby={isOlderTab ? 'older-tab-line' : undefined}
                  className={mediaToggleClass(isCameraOn)}
                >
                  {isCameraOn ? <Video size={20} /> : <VideoOff size={20} />}
                </button>
              </div>

              {isHost && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={onCloseRoom}
                  disabled={isClosingRoom}
                  aria-label={isClosingRoom ? 'Closing...' : 'Close'}
                  title={isClosingRoom ? 'Closing...' : 'Close'}
                  className="px-3 lg:px-4"
                >
                  <CircleX size={20} />
                  <span className="hidden lg:inline">{isClosingRoom ? 'Closing...' : 'Close'}</span>
                </Button>
              )}
            </div>
          )}

          <div className="col-start-2 row-start-1 justify-self-end flex items-center gap-2 shrink-0">
            <RoomActions
              isPrivate={room.visibility !== 'public'}
              isStaff={isStaff}
              onOpenInvite={onOpenInvite}
              onOpenManage={onOpenManage}
            />
            <Button type="button" variant="destructive" onClick={onLeaveRoom}>
              Leave
            </Button>
          </div>
        </div>
      </div>

      <div className="px-4 lg:px-6 pt-1 pb-0 lg:pb-1 min-h-12 flex items-center gap-x-3 flex-wrap lg:flex-nowrap">
        {roomPhase === null ? (
          <Badge variant="neutral">Chill room</Badge>
        ) : canControl ? (
          <div className="grid grid-cols-4 gap-1 w-full lg:w-auto lg:flex lg:bg-surface-2 lg:p-1 rounded-xl shrink-0">
            {PHASES.map((ph) => (
              <button
                key={ph}
                type="button"
                aria-label={PHASE_NAMES[ph]}
                aria-pressed={roomPhase === ph}
                onClick={() => onSetPhase(ph)}
                className={`min-h-11 px-1 lg:px-3 rounded-lg text-xs lg:text-sm font-bold ${
                  roomPhase === ph
                    ? `${PHASE_COLORS[ph]} ${
                        ph === 'PROBLEM'
                          ? 'hover:bg-warning-tint-hover active:bg-warning-tint-active'
                          : ph === 'SOLUTION'
                            ? 'hover:bg-success-tint-hover active:bg-success-tint-active'
                            : 'hover:bg-info-tint-hover active:bg-info-tint-active'
                      }`
                    : 'bg-surface-2 lg:bg-transparent text-fg-muted hover:text-fg hover:bg-surface-3 active:bg-surface-1'
                }`}
              >
                <span className="inline-block lowercase first-letter:uppercase">{ph}</span>
              </button>
            ))}
          </div>
        ) : (
          <Badge
            variant={
              roomPhase === 'PROBLEM' ? 'warning' : roomPhase === 'SOLUTION' ? 'success' : 'info'
            }
          >
            <span className="inline-block lowercase first-letter:uppercase">{roomPhase}</span>
          </Badge>
        )}
        {/* Without the switch the line has no height of its own on a phone. */}
        <p
          className={`min-w-0 flex-1 text-xs lg:text-sm text-fg-muted line-clamp-2 ${pomodoroState ? '' : 'max-lg:my-2'}`}
        >
          {description}
        </p>
        {pomodoroState && <FocusSwitch checked={focusEnabled} onCheckedChange={setFocusEnabled} />}
      </div>
    </div>
  );
};
