import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Eye,
  FileText,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  Moon,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  PhoneOff,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../../../../components/ui/sheet';
import { Switch } from '../../../../components/ui/switch';
import { ChatUnreadMark } from '../ChatUnreadMark';
import { CallStatusBanners } from './CallStatusBanners';
import { CallTile } from './CallTile';
import { CameraPreviewDialog } from './CameraPreviewDialog';
import {
  canPublishMedia,
  canSeeWatchDetails,
  canViewSharedScreen,
  formatCountLine,
  formatWatchCount,
  selectPhoneVisibleTiles,
} from './callRules';
import type {
  CallExtraMenuItem,
  CallTimerView,
  RoomCallViewProps,
  SharedScreenView,
} from './types';

const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)';

function matchesDesktop(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
}

function subscribeDesktop(onChange: () => void): () => void {
  const query = window.matchMedia?.(DESKTOP_MEDIA_QUERY);
  if (!query) return () => {};
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }
  query.addListener(onChange);
  return () => query.removeListener(onChange);
}

function getTimerColorClass(timer: CallTimerView): string {
  if (timer.paused) return 'text-fg-muted';
  return timer.kind === 'focus' ? 'text-timer-focus' : 'text-timer-break';
}

function formatTimerSubtitle(timer: CallTimerView): string {
  return timer.phaseLabel ? `${timer.cycleLabel} · ${timer.phaseLabel}` : timer.cycleLabel;
}

function getClampedProgressPercent(progress?: number | null): number | null {
  if (progress == null || !Number.isFinite(progress)) return null;
  return Math.round(Math.min(1, Math.max(0, progress)) * 100);
}

const SharedScreenCard: React.FC<{ sharedScreen: SharedScreenView; compact?: boolean }> = ({
  sharedScreen,
  compact = false,
}) => {
  const headline =
    sharedScreen.isLocal || sharedScreen.presenterName === 'You'
      ? 'You are sharing screen'
      : `${sharedScreen.presenterName} is sharing screen`;

  return (
    <div className="rounded-2xl bg-surface-2 border border-line overflow-hidden">
      <div className="px-3 py-2 border-b border-line flex items-center justify-between gap-2 min-w-0">
        <p className="min-w-0 flex-1 truncate text-xs font-bold text-fg">{headline}</p>
        {sharedScreen.label && (
          <span
            className="min-w-0 max-w-40 truncate text-xs text-fg-muted"
            title={sharedScreen.label}
          >
            {sharedScreen.label}
          </span>
        )}
      </div>
      <div className={`${compact ? 'aspect-video' : 'min-h-24'} overflow-hidden`}>
        {sharedScreen.contentNode ?? (
          <div className="p-4 text-xs text-fg-muted">Screen share active</div>
        )}
      </div>
    </div>
  );
};

interface WatchSectionProps {
  role: RoomCallViewProps['role'];
  watch: RoomCallViewProps['watch'];
  disabledPreviewLock?: boolean;
  onTogglePreviewLock?: (nextLocked: boolean) => void;
}

const WatchSection: React.FC<WatchSectionProps> = ({
  role,
  watch,
  disabledPreviewLock,
  onTogglePreviewLock,
}) => {
  const isHost = canSeeWatchDetails(role);
  if (watch.count <= 0 && !isHost) return null;

  const watchers = isHost ? (watch.watchers ?? []) : [];
  const lockStatusText = watch.previewPending
    ? 'Updating preview lock…'
    : watch.previewLocked
      ? 'Preview locked'
      : 'Preview open';

  return (
    <div className="border-t border-line pt-3 space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs text-fg-muted">
        <span className="inline-flex items-center gap-1">
          <Eye size={14} aria-hidden="true" />
          <span>{formatWatchCount(watch.count)}</span>
        </span>
      </div>

      {isHost && (
        <>
          <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-fg">Preview lock</p>
              <p className="text-xs text-fg-muted">{lockStatusText}</p>
            </div>
            <Switch
              checked={Boolean(watch.previewLocked)}
              disabled={Boolean(watch.previewPending || disabledPreviewLock)}
              aria-label="Preview lock"
              onCheckedChange={(next) => onTogglePreviewLock?.(next)}
            />
          </div>

          {watchers.length > 0 && (
            <ul className="space-y-1">
              {watchers.map((watcher) => (
                <li
                  key={watcher.userId}
                  className="text-xs text-fg-muted truncate px-1"
                  title={watcher.displayName}
                >
                  {watcher.displayName}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
};

export const RoomCallView: React.FC<RoomCallViewProps> = ({
  role,
  room,
  timer,
  call,
  media,
  participants,
  watch,
  sharedScreen,
  cameraPreview,
  isDeepFocus = false,
  isCallColumnFolded = false,
  disabledControls,
  studyArea,
  stage,
  unreadChat = false,
  extraMoreItems,
  callbacks,
  layout = 'auto',
  titleRef,
  moreTriggerRef,
  deepFocusButtonRef,
}) => {
  const desktopMatch = useSyncExternalStore(subscribeDesktop, matchesDesktop);
  const [peopleSheetOpen, setPeopleSheetOpen] = useState(false);
  const expandPanelButtonRef = useRef<HTMLButtonElement | null>(null);
  const foldPanelButtonRef = useRef<HTMLButtonElement | null>(null);
  const pendingFoldFocusRef = useRef<boolean | null>(null);
  const moreCloseFocusRef = useRef<(() => void) | null>(null);
  const morePeopleButtonRef = useRef<HTMLButtonElement | null>(null);

  const activeLayout = layout === 'auto' ? (desktopMatch ? 'desktop' : 'phone') : layout;

  useEffect(() => {
    if (activeLayout !== 'desktop') return;
    if (pendingFoldFocusRef.current !== isCallColumnFolded) return;
    pendingFoldFocusRef.current = null;
    (isCallColumnFolded ? expandPanelButtonRef.current : foldPanelButtonRef.current)?.focus();
  }, [isCallColumnFolded, activeLayout]);
  const canPublish = canPublishMedia(role);
  const showSharedScreen = canViewSharedScreen(role, sharedScreen);
  const isHost = canSeeWatchDetails(role);
  const mediaBlocked =
    call.status !== 'connected' ||
    Boolean(call.pendingDisconnect) ||
    Boolean(call.anotherTabActive);
  const micDisabled = mediaBlocked || Boolean(disabledControls?.mic);
  const cameraDisabled =
    mediaBlocked ||
    (!media.isCameraOn && Boolean(media.cameraSlotFull)) ||
    Boolean(disabledControls?.camera);
  const shareScreenDisabled =
    mediaBlocked ||
    media.canShareScreen === false ||
    Boolean(disabledControls?.shareScreen);
  const canShowShareScreenItem =
    canPublish &&
    call.status === 'connected' &&
    !media.isScreenSharing &&
    !media.isScreenSharePending;
  const allowedExtraItems: readonly CallExtraMenuItem[] = (extraMoreItems ?? []).filter((item) =>
    canPublish ? true : !/publish|recap|share/i.test(item.label),
  );

  const micLabel = media.isMicOn ? 'Mic on' : 'Mic off';
  const camLabel = media.isCameraOn ? 'Cam on' : 'Cam off';

  const handleMicClick = () => {
    if (micDisabled) return;
    callbacks.onToggleMic?.(!media.isMicOn);
  };

  const handleCamClick = () => {
    if (cameraDisabled) return;
    if (media.isCameraOn) {
      callbacks.onStopCamera?.();
    } else {
      callbacks.onPreviewCamera?.();
    }
  };

  const renderCallLifecycleAction = () => {
    if (call.status === 'idle') {
      return (
        <Button
          type="button"
          variant="default"
          disabled={Boolean(disabledControls?.joinCall || call.pendingDisconnect)}
          onClick={() => callbacks.onJoinCall?.()}
        >
          Join video
        </Button>
      );
    }
    if (call.status === 'connecting') {
      return (
        <Button
          type="button"
          variant="secondary"
          disabled={Boolean(disabledControls?.cancelJoin)}
          onClick={() => callbacks.onCancelJoin?.()}
        >
          Cancel
        </Button>
      );
    }
    if (call.status === 'connected') {
      return (
        <Button
          type="button"
          variant="secondary"
          disabled={Boolean(disabledControls?.leaveCall || call.pendingDisconnect)}
          onClick={() => callbacks.onLeaveCall?.()}
        >
          <PhoneOff size={16} aria-hidden="true" />
          Leave call
        </Button>
      );
    }
    return null;
  };

  const renderLeaveRoomButton = (className?: string) => (
    <Button
      type="button"
      variant="destructive"
      className={className}
      aria-label="Leave room"
      title="Leave room"
      disabled={Boolean(disabledControls?.leaveRoom)}
      onClick={() => callbacks.onLeaveRoom?.()}
    >
      Leave
    </Button>
  );

  const renderStopSharingBanner = (compact: boolean) => {
    if (!canPublish || (!media.isScreenSharing && !media.isScreenSharePending)) return null;
    return (
      <div
        className={`${
          compact ? 'px-3 pt-2' : 'px-4 pb-2 flex justify-center'
        }`}
      >
        <div className="rounded-xl bg-surface-1 border border-line px-3 py-2 flex items-center justify-between gap-3">
          <span className="text-xs font-bold text-fg">
            {media.isScreenSharing ? 'You are sharing your screen' : 'Starting screen share…'}
          </span>
          <Button
            type="button"
            variant="destructive"
            disabled={Boolean(disabledControls?.stopScreenShare)}
            onClick={() => callbacks.onStopScreenShare?.()}
          >
            Stop sharing
          </Button>
        </div>
      </div>
    );
  };

  const renderMoreDropdown = (includeShareScreen: boolean, trigger: React.ReactNode) => {
    const hasMenuActions = includeShareScreen || allowedExtraItems.length > 0;
    return (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            const focus = moreCloseFocusRef.current;
            if (!focus) return;
            moreCloseFocusRef.current = null;
            event.preventDefault();
            focus();
          }}
        >
          {includeShareScreen && (
            <DropdownMenuItem
              disabled={shareScreenDisabled}
              onSelect={() => {
                if (!shareScreenDisabled) callbacks.onShareScreen?.();
              }}
            >
              <MonitorUp size={16} aria-hidden="true" />
              Share screen
            </DropdownMenuItem>
          )}
          {allowedExtraItems.map((item) => (
            <DropdownMenuItem
              key={item.id}
              disabled={Boolean(item.disabled)}
              onSelect={() => {
                if (item.disabled) return;
                moreCloseFocusRef.current = item.onCloseAutoFocus ?? null;
                item.onSelect();
              }}
            >
              {item.label}
            </DropdownMenuItem>
          ))}
          {!hasMenuActions && <DropdownMenuLabel>No extra actions</DropdownMenuLabel>}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const stageToggle = stage && (
    <Button
      ref={stage.toggleRef}
      type="button"
      variant="secondary"
      aria-label={`Switch to ${stage.on ? '2D' : '3D'} view`}
      onClick={stage.onToggle}
    >
      {stage.on ? '2D' : '3D'}
    </Button>
  );

  const progressPercent = timer ? getClampedProgressPercent(timer.progress) : null;
  const hasAlert =
    call.status === 'error' ||
    Boolean(call.error) ||
    Boolean(call.pendingDisconnect) ||
    Boolean(call.anotherTabActive) ||
    call.status === 'unavailable' ||
    (call.status === 'connected' && Boolean(call.audioPlaybackBlocked)) ||
    (canPublish && Boolean(media.cameraSlotFull));
  const hasBanners = hasAlert || call.status === 'idle' || call.status === 'connecting';

  const desktopHeader = (
    <header className="shrink-0 bg-surface-1 border-b border-line px-4 py-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
      <div className="min-w-0">
        <h1
          ref={titleRef}
          tabIndex={-1}
          className="font-display text-xl font-bold text-fg truncate"
          title={room.title}
        >
          {room.title}
        </h1>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
          <span>{formatCountLine(room.onlineCount, room.maxCapacity)}</span>
          {room.topic && <span className="min-w-0 flex-1 truncate" title={room.topic}>{room.topic}</span>}
          {watch.count > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{formatWatchCount(watch.count)}</span>
            </>
          )}
        </div>
      </div>

      {timer ? (
        <div className="flex flex-col items-center gap-1 text-center">
          <span className={`font-mono text-2xl font-bold tabular-nums ${getTimerColorClass(timer)}`}>
            {timer.formattedTime}
          </span>
          <span className="text-xs text-fg-muted">{formatTimerSubtitle(timer)}</span>
          {progressPercent !== null && (
            <div className="h-1 w-32 rounded-full bg-surface-3 overflow-hidden">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          )}
        </div>
      ) : (
        <div />
      )}

      <div className="justify-self-end flex items-center gap-2">
        {role === 'watch' && <Badge variant="neutral">Watching</Badge>}
        {stageToggle}
      </div>
    </header>
  );

  const desktopControls = (
    <>
      {renderStopSharingBanner(false)}

      {isCallColumnFolded && hasAlert && (
        <div className="max-h-44 shrink-0 overflow-y-auto px-4 pb-2">
          <CallStatusBanners
            role={role}
            call={call}
            media={media}
            watch={watch}
            disabledControls={disabledControls}
            callbacks={callbacks}
          />
        </div>
      )}

      <div className="shrink-0 px-4 pb-4 pt-2 flex justify-center">
        <div className="bg-surface-1 border border-line rounded-2xl p-2 flex flex-wrap items-center justify-center gap-1 xl:gap-2 max-w-full">
          {canPublish ? (
            <>
              <Button
                ref={deepFocusButtonRef}
                type="button"
                variant={isDeepFocus ? 'default' : 'soft'}
                className="px-2 xl:px-4 text-xs xl:text-base"
                aria-pressed={Boolean(isDeepFocus)}
                disabled={Boolean(disabledControls?.deepFocus)}
                onClick={() => callbacks.onToggleDeepFocus?.(!isDeepFocus)}
              >
                <Moon size={16} aria-hidden="true" />
                Deep focus
              </Button>

              <Button
                type="button"
                variant={media.isMicOn ? 'secondary' : 'ghost'}
                className="px-2 xl:px-4 text-xs xl:text-base disabled:opacity-100 disabled:text-fg-subtle"
                aria-pressed={media.isMicOn}
                disabled={micDisabled}
                onClick={handleMicClick}
              >
                {media.isMicOn ? (
                  <Mic size={16} aria-hidden="true" />
                ) : (
                  <MicOff size={16} aria-hidden="true" />
                )}
                {micLabel}
              </Button>

              <Button
                type="button"
                variant={media.isCameraOn ? 'secondary' : 'ghost'}
                className="px-2 xl:px-4 text-xs xl:text-base disabled:opacity-100 disabled:text-fg-subtle"
                aria-pressed={media.isCameraOn}
                disabled={cameraDisabled}
                onClick={handleCamClick}
              >
                {media.isCameraOn ? (
                  <Video size={16} aria-hidden="true" />
                ) : (
                  <VideoOff size={16} aria-hidden="true" />
                )}
                {camLabel}
              </Button>

              <Button
                type="button"
                variant="ghost"
                className="px-2 xl:px-4 text-xs xl:text-base"
                disabled={Boolean(disabledControls?.plan)}
                onClick={(event) => callbacks.onOpenPlan?.(event.currentTarget)}
              >
                <FileText size={16} aria-hidden="true" />
                Plan
              </Button>
            </>
          ) : (
            <Badge variant="neutral">
              <Eye size={14} aria-hidden="true" />
              Watching · receive-only
            </Badge>
          )}

          {(canPublish || Boolean(callbacks.onOpenChat)) && (
            <Button
              type="button"
              variant="ghost"
              className="px-2 xl:px-4 text-xs xl:text-base"
              disabled={Boolean(disabledControls?.chat)}
              onClick={() => callbacks.onOpenChat?.()}
            >
              <MessageSquare size={16} aria-hidden="true" />
              Chat
              {unreadChat && <ChatUnreadMark />}
            </Button>
          )}

          {(canPublish || allowedExtraItems.length > 0) &&
            renderMoreDropdown(
              canShowShareScreenItem && isCallColumnFolded,
              <Button
                ref={moreTriggerRef}
                type="button"
                variant="ghost"
                className="px-2 xl:px-4 text-xs xl:text-base"
                disabled={Boolean(disabledControls?.more)}
              >
                <MoreHorizontal size={16} aria-hidden="true" />
                More
              </Button>,
            )}

          {renderLeaveRoomButton('px-2 xl:px-4 text-xs xl:text-base')}
        </div>
      </div>
    </>
  );

  const desktopPanel = (
    <aside className="bg-surface-1 border-t xl:border-t-0 xl:border-l border-line max-h-64 xl:max-h-none min-h-0 flex flex-col">
      {isCallColumnFolded ? (
        <div className="flex-1 min-h-0 px-4 py-2 flex items-center gap-4 xl:flex-col xl:px-2 xl:py-4">
          <Button
            ref={expandPanelButtonRef}
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Expand call panel"
            title="Expand call panel"
            aria-expanded={false}
            onClick={() => {
              pendingFoldFocusRef.current = false;
              callbacks.onFoldChange?.(false);
            }}
          >
            <PanelRightOpen size={18} aria-hidden="true" />
          </Button>
          <span className="text-sm font-bold text-fg tabular-nums" title="In call">
            {call.inCallCount}
          </span>
          {canPublish && (
            <div className="flex flex-col items-center gap-3 text-fg-muted">
              {media.isMicOn ? (
                <Mic size={16} className="text-fg" aria-hidden="true" />
              ) : (
                <MicOff size={16} aria-hidden="true" />
              )}
              {media.isCameraOn ? (
                <Video size={16} className="text-fg" aria-hidden="true" />
              ) : (
                <VideoOff size={16} aria-hidden="true" />
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 border-b border-line px-4 py-2 xl:block xl:px-0 xl:py-0">
            <div className="flex min-w-0 items-center justify-between gap-2 xl:p-4 xl:pb-3">
              <h2 className="truncate font-display text-xl font-bold text-fg">
                Study together
              </h2>
              <Button
                ref={foldPanelButtonRef}
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Fold call panel"
                title="Fold call panel"
                aria-expanded={true}
                onClick={() => {
                  pendingFoldFocusRef.current = true;
                  callbacks.onFoldChange?.(true);
                }}
              >
                <PanelRightClose size={18} aria-hidden="true" />
              </Button>
            </div>

            <div className="flex items-center justify-between gap-2 xl:px-4 xl:pb-3">
              <span className="text-sm text-fg-muted tabular-nums">
                {call.inCallCount} in call
              </span>
              {renderCallLifecycleAction()}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
            <CallStatusBanners
              role={role}
              call={call}
              media={media}
              watch={watch}
              disabledControls={disabledControls}
              callbacks={callbacks}
            />

            {showSharedScreen && sharedScreen && (
              <SharedScreenCard sharedScreen={sharedScreen} />
            )}

            <div className="grid grid-cols-[repeat(2,minmax(0,16rem))] gap-2 xl:grid-cols-1">
              {participants.map((participant) => (
                <CallTile key={participant.userId} participant={participant} />
              ))}
            </div>

            {canShowShareScreenItem && (
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled={shareScreenDisabled}
                onClick={() => callbacks.onShareScreen?.()}
              >
                <MonitorUp size={16} aria-hidden="true" />
                Share screen
              </Button>
            )}

            <WatchSection
              role={role}
              watch={watch}
              disabledPreviewLock={disabledControls?.previewLock}
              onTogglePreviewLock={callbacks.onTogglePreviewLock}
            />
          </div>
        </>
      )}
    </aside>
  );

  const phoneHeader = (
    <header className="shrink-0 bg-surface-1 border-b border-line px-3 py-2 space-y-2">
      <div className="flex items-start justify-between gap-2 min-w-0">
        <div className="min-w-0 flex-1">
          <h1
            ref={titleRef}
            tabIndex={-1}
            className="font-display text-xl font-bold text-fg truncate"
            title={room.title}
          >
            {room.title}
          </h1>
          {room.topic && <p className="mr-4 truncate text-xs text-fg-muted" title={room.topic}>{room.topic}</p>}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
            <span>{formatCountLine(room.onlineCount, room.maxCapacity)}</span>
            {watch.count > 0 && <span>{formatWatchCount(watch.count)}</span>}
            {role === 'watch' && <Badge variant="neutral">Watching</Badge>}
          </div>
        </div>
        <div className="shrink-0">{renderLeaveRoomButton()}</div>
      </div>

      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0 flex items-baseline gap-2 flex-wrap">
          {timer && (
            <>
              <span
                className={`font-mono text-2xl font-bold tabular-nums ${getTimerColorClass(timer)}`}
              >
                {timer.formattedTime}
              </span>
              <span className="text-xs text-fg-muted">{formatTimerSubtitle(timer)}</span>
            </>
          )}
        </div>
        <div className="shrink-0 flex items-center gap-2">
          {stageToggle}
          {renderCallLifecycleAction()}
        </div>
      </div>
    </header>
  );

  const phoneBanners = hasBanners && (
    <div className="shrink-0 px-3 pt-2 space-y-2">
      <CallStatusBanners
        role={role}
        call={call}
        media={media}
        watch={watch}
        disabledControls={disabledControls}
        callbacks={callbacks}
      />
    </div>
  );
  // An alert must not scroll behind the scene or hide with the Video tab.
  const pinBanners = typeof studyArea === 'function' && hasAlert;

  const phoneMedia = (
    <>
      {showSharedScreen && sharedScreen && (
        <div className="shrink-0 px-3 pt-2">
          <SharedScreenCard sharedScreen={sharedScreen} compact />
        </div>
      )}
      {!pinBanners && !stage?.on && phoneBanners}

      <div className="shrink-0 px-3 py-2 space-y-2 bg-surface border-t border-line">
        {!showSharedScreen && (
          (() => {
            const { visible } = selectPhoneVisibleTiles(participants, 0, 2);
            if (visible.length === 0) return null;
            return (
              <div className="grid grid-cols-2 gap-2">
                {visible.map((participant) => (
                  <CallTile key={participant.userId} participant={participant} compact />
                ))}
              </div>
            );
          })()
        )}

        {(() => {
          const showMorePeople =
            participants.length > 2 || showSharedScreen || isHost;
          const showDeepFocus = canPublish;
          if (!showMorePeople && !showDeepFocus) return null;

          return (
            <div
              className={`grid ${
                showMorePeople && showDeepFocus ? 'grid-cols-2' : 'grid-cols-1'
              } gap-2`}
            >
              {showMorePeople && (
                <Button
                  ref={morePeopleButtonRef}
                  type="button"
                  variant="secondary"
                  className="w-full min-w-0 px-2 text-sm"
                  onClick={() => setPeopleSheetOpen(true)}
                >
                  <Users size={16} aria-hidden="true" />
                  <span className="truncate">More people</span>
                </Button>
              )}
              {showDeepFocus && (
                <Button
                  ref={deepFocusButtonRef}
                  type="button"
                  variant={isDeepFocus ? 'default' : 'soft'}
                  className="w-full min-w-0 px-2 text-sm"
                  aria-pressed={Boolean(isDeepFocus)}
                  disabled={Boolean(disabledControls?.deepFocus)}
                  onClick={() => callbacks.onToggleDeepFocus?.(!isDeepFocus)}
                >
                  <Moon size={16} aria-hidden="true" />
                  <span className="truncate">Deep focus</span>
                </Button>
              )}
            </div>
          );
        })()}
      </div>

      {!pinBanners && stage?.on && phoneBanners}
    </>
  );

  const phoneControls = (
    <div className="shrink-0 bg-surface-1 border-t border-line pb-1">
      {renderStopSharingBanner(true)}

      {canPublish ? (
        <div className="grid grid-cols-5 gap-1 px-1 pt-1">
          <button
            type="button"
            aria-pressed={media.isMicOn}
            disabled={micDisabled}
            onClick={handleMicClick}
            className={`min-h-11 min-w-0 rounded-xl px-1 py-1 flex flex-col items-center justify-center gap-1 text-xs font-bold disabled:cursor-not-allowed ${
              media.isMicOn
                ? 'bg-surface-3 text-fg enabled:hover:bg-surface-3-hover enabled:active:bg-surface-3-active disabled:bg-surface-2 disabled:text-fg-subtle'
                : 'text-fg-muted enabled:hover:bg-surface-2 enabled:hover:text-fg enabled:active:bg-surface-3 disabled:text-fg-subtle'
            }`}
          >
            {media.isMicOn ? (
              <Mic size={16} aria-hidden="true" />
            ) : (
              <MicOff size={16} aria-hidden="true" />
            )}
            <span className="truncate max-w-full">{micLabel}</span>
          </button>

          <button
            type="button"
            aria-pressed={media.isCameraOn}
            disabled={cameraDisabled}
            onClick={handleCamClick}
            className={`min-h-11 min-w-0 rounded-xl px-1 py-1 flex flex-col items-center justify-center gap-1 text-xs font-bold disabled:cursor-not-allowed ${
              media.isCameraOn
                ? 'bg-surface-3 text-fg enabled:hover:bg-surface-3-hover enabled:active:bg-surface-3-active disabled:bg-surface-2 disabled:text-fg-subtle'
                : 'text-fg-muted enabled:hover:bg-surface-2 enabled:hover:text-fg enabled:active:bg-surface-3 disabled:text-fg-subtle'
            }`}
          >
            {media.isCameraOn ? (
              <Video size={16} aria-hidden="true" />
            ) : (
              <VideoOff size={16} aria-hidden="true" />
            )}
            <span className="truncate max-w-full">{camLabel}</span>
          </button>

          <button
            type="button"
            disabled={Boolean(disabledControls?.plan)}
            onClick={(event) => callbacks.onOpenPlan?.(event.currentTarget)}
            className="min-h-11 min-w-0 rounded-xl px-1 py-1 flex flex-col items-center justify-center gap-1 text-xs font-bold text-fg-muted enabled:hover:bg-surface-2 enabled:hover:text-fg enabled:active:bg-surface-3 disabled:text-fg-subtle disabled:cursor-not-allowed"
          >
            <FileText size={16} aria-hidden="true" />
            <span className="truncate max-w-full">Plan</span>
          </button>

          <button
            type="button"
            disabled={Boolean(disabledControls?.chat)}
            onClick={() => callbacks.onOpenChat?.()}
            className="min-h-11 min-w-0 rounded-xl px-1 py-1 flex flex-col items-center justify-center gap-1 text-xs font-bold text-fg-muted enabled:hover:bg-surface-2 enabled:hover:text-fg enabled:active:bg-surface-3 disabled:text-fg-subtle disabled:cursor-not-allowed"
          >
            <MessageSquare size={16} aria-hidden="true" />
            <span className="truncate max-w-full">Chat</span>
            {unreadChat && <ChatUnreadMark />}
          </button>

          {renderMoreDropdown(
            canShowShareScreenItem,
            <button
              ref={moreTriggerRef}
              type="button"
              disabled={Boolean(disabledControls?.more)}
              className="min-h-11 min-w-0 rounded-xl px-1 py-1 flex flex-col items-center justify-center gap-1 text-xs font-bold text-fg-muted enabled:hover:bg-surface-2 enabled:hover:text-fg enabled:active:bg-surface-3 disabled:text-fg-subtle disabled:cursor-not-allowed"
            >
              <MoreHorizontal size={16} aria-hidden="true" />
              <span className="truncate max-w-full">More</span>
            </button>,
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 px-2 py-1">
          <span className="text-xs text-fg-muted inline-flex items-center gap-1">
            <Eye size={14} aria-hidden="true" />
            Watching · receive-only
          </span>
          <div className="flex items-center gap-1">
            {callbacks.onOpenChat && (
              <Button
                type="button"
                variant="ghost"
                disabled={Boolean(disabledControls?.chat)}
                onClick={() => callbacks.onOpenChat?.()}
              >
                <MessageSquare size={16} aria-hidden="true" />
                Chat
              </Button>
            )}
            {allowedExtraItems.length > 0 &&
              renderMoreDropdown(
                false,
                <Button
                  ref={moreTriggerRef}
                  type="button"
                  variant="ghost"
                  disabled={Boolean(disabledControls?.more)}
                >
                  <MoreHorizontal size={16} aria-hidden="true" />
                  More
                </Button>,
              )}
          </div>
        </div>
      )}
    </div>
  );

  const isDesktop = activeLayout === 'desktop';
  // Keep the outgoing layout out of the way while the media-query change commits.
  const breakpointClass = layout === 'auto'
    ? (isDesktop ? 'max-[1024px]:invisible' : 'min-[1024px]:invisible')
    : '';
  const hasStudyMediaSlot = typeof studyArea === 'function';
  const studyContent = hasStudyMediaSlot
    ? studyArea(isDesktop ? undefined : phoneMedia)
    : studyArea;

  return (
    <>
      <div
        className={`h-full min-h-0 bg-surface ${breakpointClass} ${
          isDesktop
            ? `grid grid-cols-1 grid-rows-[minmax(24rem,1fr)_auto] max-lg:overflow-y-auto lg:grid-rows-[minmax(0,1fr)_auto] xl:grid-rows-1 ${
                isCallColumnFolded
                  ? 'xl:grid-cols-[minmax(0,1fr)_72px]'
                  : 'xl:grid-cols-[minmax(0,1fr)_304px]'
              }`
            : 'flex flex-col'
        }`}
      >
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {isDesktop ? desktopHeader : phoneHeader}

          <div className={`flex min-h-0 flex-1 flex-col ${
            isDesktop ? 'overflow-hidden max-lg:min-h-46' : hasStudyMediaSlot ? 'overflow-hidden' : 'overflow-y-auto'
          }`}>
            {!isDesktop && pinBanners && phoneBanners}
            {!isDesktop && !hasStudyMediaSlot && phoneMedia}
            <div className={`flex flex-1 flex-col ${isDesktop ? 'min-h-46 lg:min-h-0' : hasStudyMediaSlot ? 'min-h-0' : 'min-h-46'}`}>
              {studyContent}
            </div>
          </div>

          {isDesktop ? desktopControls : phoneControls}
        </div>

        {isDesktop && desktopPanel}
      </div>

      {!isDesktop && (
        <Sheet open={peopleSheetOpen} onOpenChange={setPeopleSheetOpen}>
          <SheetContent
            side="bottom"
            className="max-h-[85dvh] overflow-y-auto"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              morePeopleButtonRef.current?.focus();
            }}
          >
            <SheetHeader>
              <SheetTitle>People in call</SheetTitle>
              <SheetDescription>{call.inCallCount} in call</SheetDescription>
            </SheetHeader>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {participants.map((participant) => (
                <CallTile key={participant.userId} participant={participant} />
              ))}
            </div>
            <WatchSection
              role={role}
              watch={watch}
              disabledPreviewLock={disabledControls?.previewLock}
              onTogglePreviewLock={callbacks.onTogglePreviewLock}
            />
          </SheetContent>
        </Sheet>
      )}

      <CameraPreviewDialog
        role={role}
        cameraPreview={cameraPreview}
        media={media}
        disabledControls={disabledControls}
        callbacks={callbacks}
      />
    </>
  );
};
