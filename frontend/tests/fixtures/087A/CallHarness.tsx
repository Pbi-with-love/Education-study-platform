import React, { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, MessageSquare, Monitor, SlidersHorizontal } from 'lucide-react';
import { Badge } from '../../../src/components/ui/badge';
import { Button } from '../../../src/components/ui/button';
import { Card } from '../../../src/components/ui/card';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../../../src/components/ui/sheet';
import {
  RoomCallView,
  type CallConnectionStatus,
  type CallErrorView,
  type CallRole,
  type CameraPreviewView,
  type SharedScreenView,
} from '../../../src/features/room/components/call';
import {
  SAMPLE_LONG_NAME_PARTICIPANTS,
  SAMPLE_LONG_ROOM,
  SAMPLE_PARTICIPANTS,
  SAMPLE_ROOM,
  SAMPLE_TIMER,
  SAMPLE_WATCHERS,
} from './sampleData';

export type HarnessScenario =
  | 'joined'
  | 'idle'
  | 'connecting'
  | 'preview'
  | 'screen'
  | 'camera_full'
  | 'play_audio'
  | 'error'
  | 'unavailable'
  | 'long_names'
  | 'watch';

interface InitialHarnessConfig {
  scenario: HarnessScenario;
  role: CallRole;
  clean: boolean;
}

function parseInitialConfig(): InitialHarnessConfig {
  if (typeof window === 'undefined') {
    return { scenario: 'joined', role: 'host', clean: false };
  }
  const params = new URLSearchParams(window.location.search);
  const rawScenario = params.get('scenario') ?? 'joined';
  const validScenarios: readonly HarnessScenario[] = [
    'joined',
    'idle',
    'connecting',
    'preview',
    'screen',
    'camera_full',
    'play_audio',
    'error',
    'unavailable',
    'long_names',
    'watch',
  ];
  const scenario: HarnessScenario = validScenarios.includes(rawScenario as HarnessScenario)
    ? (rawScenario as HarnessScenario)
    : 'joined';

  const rawRole = params.get('role');
  const role: CallRole =
    rawRole === 'host' || rawRole === 'member' || rawRole === 'watch'
      ? rawRole
      : scenario === 'watch'
        ? 'watch'
        : 'host';

  return {
    scenario,
    role,
    clean: params.get('clean') === '1',
  };
}

function buildSimulatedScreen(presenterName: string, isLocal: boolean): SharedScreenView {
  return {
    presenterId: isLocal ? 'u-you' : 'u-minh',
    presenterName,
    label: 'Unit 4 — Academic Reading Notes',
    isLocal,
    contentNode: (
      <div className="size-full bg-surface-2 p-4 flex flex-col justify-between gap-2 text-left">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-xs font-bold text-primary">
            <Monitor size={16} aria-hidden="true" />
            Shared screen · {presenterName}
          </span>
          <Badge variant="info">Slides</Badge>
        </div>
        <div className="space-y-1">
          <p className="text-sm font-bold text-fg">Unit 4 — Paragraph Coherence</p>
          <p className="text-xs text-fg-muted">
            Identify the topic sentence, transition cues, and supporting evidence in excerpt B.
          </p>
        </div>
      </div>
    ),
  };
}

function buildSimulatedCameraPreview(): React.ReactNode {
  return (
    <div className="size-full bg-surface-2 p-4 flex flex-col items-center justify-center gap-2 text-center">
      <div className="size-16 rounded-full bg-surface-3 border border-line flex items-center justify-center text-base font-bold text-fg">
        YO
      </div>
      <p className="text-xs text-fg-muted">Local private preview frame (simulated)</p>
    </div>
  );
}

export const CallHarness: React.FC = () => {
  const initial = useMemo(() => parseInitialConfig(), []);

  const [role, setRole] = useState<CallRole>(initial.role);
  const [status, setStatus] = useState<CallConnectionStatus>(() => {
    if (initial.scenario === 'idle') return 'idle';
    if (initial.scenario === 'connecting') return 'connecting';
    if (initial.scenario === 'error') return 'error';
    if (initial.scenario === 'unavailable') return 'unavailable';
    return 'connected';
  });
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(initial.scenario === 'screen');
  const [remoteScreenActive, setRemoteScreenActive] = useState(false);
  const [cameraSlotFull, setCameraSlotFull] = useState(initial.scenario === 'camera_full');
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(
    initial.scenario === 'play_audio',
  );
  const [previewLocked, setPreviewLocked] = useState(false);
  const [cameraPreview, setCameraPreview] = useState<CameraPreviewView>(() =>
    initial.scenario === 'preview'
      ? { status: 'open', previewNode: buildSimulatedCameraPreview() }
      : { status: 'closed' },
  );
  const [callError, setCallError] = useState<CallErrorView | null>(() =>
    initial.scenario === 'error'
      ? {
          message: 'Call connection interrupted. Your study session is still active.',
          retryable: true,
          source: 'call',
        }
      : null,
  );
  const [useLongNames, setUseLongNames] = useState(initial.scenario === 'long_names');
  const [isDeepFocus, setIsDeepFocus] = useState(false);
  const [isFolded, setIsFolded] = useState(false);
  const [lastEvent, setLastEvent] = useState('none');
  const [roomLeftCount, setRoomLeftCount] = useState(0);
  const [callLeftCount, setCallLeftCount] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const baseParticipants = useLongNames ? SAMPLE_LONG_NAME_PARTICIPANTS : SAMPLE_PARTICIPANTS;
  const participants = useMemo(
    () =>
      baseParticipants.map((p) =>
        p.isSelf
          ? {
              ...p,
              isMicOn,
              isCameraOn,
              videoNode: isCameraOn ? (
                <div className="size-full bg-surface-3 flex items-center justify-center text-xs font-bold text-fg">
                  Camera live
                </div>
              ) : undefined,
            }
          : p,
      ),
    [baseParticipants, isMicOn, isCameraOn],
  );

  const activeScreen: SharedScreenView | null = isScreenSharing
    ? buildSimulatedScreen('You', true)
    : remoteScreenActive
      ? buildSimulatedScreen(baseParticipants[0]?.displayName ?? 'Minh', false)
      : null;

  const watchCount = initial.scenario === 'watch' ? 2 : 1;
  const watchers = SAMPLE_WATCHERS.slice(0, watchCount);

  function applyScenario(next: HarnessScenario): void {
    setCallError(null);
    setCameraPreview({ status: 'closed' });
    setAudioPlaybackBlocked(false);
    setCameraSlotFull(false);
    setIsScreenSharing(false);
    setRemoteScreenActive(false);
    setUseLongNames(false);
    setIsMicOn(false);
    setIsCameraOn(false);
    setIsDeepFocus(false);
    setLastEvent(`scenario:${next}`);

    switch (next) {
      case 'idle':
        setRole('host');
        setStatus('idle');
        break;
      case 'connecting':
        setRole('host');
        setStatus('connecting');
        break;
      case 'joined':
        setRole('host');
        setStatus('connected');
        break;
      case 'preview':
        setRole('host');
        setStatus('connected');
        setCameraPreview({ status: 'open', previewNode: buildSimulatedCameraPreview() });
        break;
      case 'screen':
        setRole('host');
        setStatus('connected');
        setIsScreenSharing(true);
        break;
      case 'camera_full':
        setRole('member');
        setStatus('connected');
        setCameraSlotFull(true);
        break;
      case 'play_audio':
        setRole('member');
        setStatus('connected');
        setAudioPlaybackBlocked(true);
        break;
      case 'error':
        setRole('host');
        setStatus('error');
        setCallError({
          message: 'Call connection interrupted. Your study session is still active.',
          retryable: true,
          source: 'call',
        });
        break;
      case 'unavailable':
        setRole('member');
        setStatus('unavailable');
        break;
      case 'long_names':
        setRole('host');
        setStatus('connected');
        setUseLongNames(true);
        break;
      case 'watch':
        setRole('watch');
        setStatus('connected');
        setRemoteScreenActive(true);
        break;
    }
    setDrawerOpen(false);
  }

  const studyArea = (
    <div className="space-y-4">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen size={18} className="text-accent shrink-0" aria-hidden="true" />
            <h2 className="text-base font-bold text-fg truncate">2D Study Desk</h2>
          </div>
          <Badge variant="warning">Problem phase</Badge>
        </div>
        <p className="text-sm text-fg-muted max-w-prose">
          Read the passage quietly and note two key phrases before the discussion round starts.
          Your study desk, timer, and notes stay active while video controls operate independently.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-line text-sm">
          <div className="space-y-1">
            <p className="font-bold text-fg flex items-center gap-2">
              <CheckCircle2 size={16} className="text-success shrink-0" aria-hidden="true" />
              Session goals
            </p>
            <p className="text-xs text-fg-muted">1. Outline two reading responses</p>
            <p className="text-xs text-fg-muted">2. Review vocabulary flashcards</p>
          </div>
          <div className="space-y-1">
            <p className="font-bold text-fg flex items-center gap-2">
              <MessageSquare size={16} className="text-primary shrink-0" aria-hidden="true" />
              Room chat
            </p>
            <p className="text-xs text-fg-muted">
              Chat opens in the next phase or during a break.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );

  return (
    <div className="min-h-dvh bg-surface text-fg flex flex-col">
      {!initial.clean && (
        <div
          data-testid="fixture-bar"
          className="h-11 shrink-0 bg-surface border-b border-line px-3 flex items-center justify-between gap-2 overflow-hidden"
        >
          <div className="min-w-0 flex items-center gap-2 text-xs text-fg-muted truncate">
            <span className="font-bold text-fg shrink-0">087A</span>
            <span data-testid="fixture-status" className="truncate">
              {role} · {status}
            </span>
            <span data-testid="fixture-last-event" className="hidden sm:inline truncate">
              Event: {lastEvent}
            </span>
            <span data-testid="fixture-exit-counts" className="sr-only">
              callLeft={callLeftCount} roomLeft={roomLeftCount}
            </span>
          </div>

          <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetTrigger asChild>
              <Button type="button" variant="ghost" className="min-h-11 px-2 text-xs">
                <SlidersHorizontal size={16} aria-hidden="true" />
                <span>Scenarios</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="overflow-y-auto">
              <SheetHeader>
                <SheetTitle>087A Fixture Scenarios</SheetTitle>
                <SheetDescription>
                  Simulate controlled props, role changes, and callbacks without a backend.
                </SheetDescription>
              </SheetHeader>

              <div className="space-y-4 text-sm">
                <div className="rounded-xl bg-surface-2 p-3 space-y-1 text-xs">
                  <p data-testid="drawer-last-event" className="text-fg font-bold">
                    Last event: {lastEvent}
                  </p>
                  <p data-testid="drawer-exit-counts" className="text-fg-muted">
                    Leave call: {callLeftCount} · Leave room: {roomLeftCount}
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-bold text-fg-muted">Role</p>
                  <div className="flex flex-wrap gap-2">
                    {(['host', 'member', 'watch'] as const).map((nextRole) => (
                      <Button
                        key={nextRole}
                        type="button"
                        variant={role === nextRole ? 'soft' : 'secondary'}
                        onClick={() => {
                          setRole(nextRole);
                          setLastEvent(`role:${nextRole}`);
                        }}
                      >
                        Role: {nextRole}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-bold text-fg-muted">Call state</p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="secondary" onClick={() => applyScenario('idle')}>
                      Idle
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => applyScenario('connecting')}
                    >
                      Connecting
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => applyScenario('joined')}
                    >
                      Joined (4)
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => applyScenario('preview')}
                    >
                      Camera preview
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => applyScenario('screen')}
                    >
                      Screen share
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => applyScenario('camera_full')}
                    >
                      Camera full
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => applyScenario('play_audio')}
                    >
                      Play audio
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => applyScenario('error')}
                    >
                      Retryable error
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => applyScenario('unavailable')}
                    >
                      Unavailable
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => applyScenario('long_names')}
                    >
                      Long names (6)
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => applyScenario('watch')}
                    >
                      Watch mode
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-bold text-fg-muted">Quick toggles</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        setStatus('connected');
                        setCallError(null);
                        setLastEvent('confirm:connected');
                      }}
                    >
                      Confirm connected
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        setRemoteScreenActive((v) => !v);
                        setLastEvent('toggle:remote-screen');
                      }}
                    >
                      Toggle remote screen
                    </Button>
                  </div>
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      )}

      <div className={initial.clean ? 'h-dvh min-h-0 flex flex-col' : 'h-[calc(100dvh-44px)] min-h-0 flex flex-col'}>
        <RoomCallView
          role={role}
          room={useLongNames ? SAMPLE_LONG_ROOM : SAMPLE_ROOM}
          timer={SAMPLE_TIMER}
          call={{
            status,
            inCallCount: status === 'connected' ? participants.length : 0,
            audioPlaybackBlocked,
            unavailableReason:
              status === 'unavailable' ? 'Video calls are currently unavailable.' : undefined,
            error: callError,
          }}
          media={{
            isMicOn,
            isCameraOn,
            isScreenSharing,
            cameraSlotFull,
            canShareScreen: true,
          }}
          participants={participants}
          watch={{
            count: watchCount,
            watchers,
            previewLocked,
            previewPending: false,
          }}
          sharedScreen={activeScreen}
          cameraPreview={cameraPreview}
          isDeepFocus={isDeepFocus}
          isCallColumnFolded={isFolded}
          studyArea={studyArea}
          callbacks={{
            onJoinCall: () => {
              setLastEvent('joinCall');
              setStatus('connecting');
            },
            onCancelJoin: () => {
              setLastEvent('cancelJoin');
              setStatus('idle');
            },
            onLeaveCall: () => {
              setLastEvent('leaveCall');
              setCallLeftCount((c) => c + 1);
              setStatus('idle');
              setIsMicOn(false);
              setIsCameraOn(false);
              setIsScreenSharing(false);
              setCameraPreview({ status: 'closed' });
            },
            onPlayAudio: () => {
              setLastEvent('playAudio');
              setAudioPlaybackBlocked(false);
            },
            onToggleMic: (next) => {
              setLastEvent(`mic:${next ? 'on' : 'off'}`);
              setIsMicOn(next);
            },
            onPreviewCamera: () => {
              setLastEvent('previewCamera');
              setCameraPreview({ status: 'open', previewNode: buildSimulatedCameraPreview() });
            },
            onCancelCameraPreview: () => {
              setLastEvent('cancelCameraPreview');
              setCameraPreview({ status: 'closed' });
            },
            onShareCamera: () => {
              setLastEvent('shareCamera');
              setCameraPreview({ status: 'closed' });
              setIsCameraOn(true);
            },
            onStopCamera: () => {
              setLastEvent('stopCamera');
              setIsCameraOn(false);
            },
            onShareScreen: () => {
              setLastEvent('shareScreen');
              setIsScreenSharing(true);
            },
            onStopScreenShare: () => {
              setLastEvent('stopScreenShare');
              setIsScreenSharing(false);
            },
            onKeepListening: () => {
              setLastEvent('keepListening');
              setCameraSlotFull(false);
            },
            onRetry: () => {
              setLastEvent('retry');
              setCallError(null);
              setStatus('connecting');
            },
            onToggleDeepFocus: (next) => {
              setLastEvent(`deepFocus:${next ? 'on' : 'off'}`);
              setIsDeepFocus(next);
              if (next) {
                setIsMicOn(false);
                setIsCameraOn(false);
                setIsScreenSharing(false);
              }
            },
            onOpenPlan: () => setLastEvent('openPlan'),
            onOpenChat: () => setLastEvent('openChat'),
            onLeaveRoom: () => {
              setLastEvent('leaveRoom');
              setRoomLeftCount((c) => c + 1);
            },
            onTogglePreviewLock: (nextLocked) => {
              setLastEvent(`previewLock:${nextLocked ? 'locked' : 'open'}`);
              setPreviewLocked(nextLocked);
            },
            onFoldChange: (folded) => {
              setLastEvent(`fold:${folded ? 'folded' : 'open'}`);
              setIsFolded(folded);
            },
          }}
        />
      </div>
    </div>
  );
};
