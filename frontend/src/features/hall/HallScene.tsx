import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Compass,
  List,
  MapPin,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card, CardTitle } from '../../components/ui/card';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../../components/ui/sheet';
import { Switch } from '../../components/ui/switch';
import { createSceneLifecycle } from './lifecycle';
import {
  DRAG_THRESHOLD_PX,
  DRAG_YAW_PER_PX,
  TURN_BUTTON_STEP,
  computeJoystickVector,
  mapMovementKey,
  shouldIgnoreKeyboardTarget,
} from './movement';
import { DEFAULT_HALL_LAYOUT, DEFAULT_LOCAL_AVATAR } from './sampleLayout';
import type {
  HallAvatarAppearance,
  HallFrameProjection,
  HallPhase,
  HallRuntime,
  HallRuntimeModule,
  HallSceneController,
  HallSceneHandle,
  HallSceneProps,
  HallSeatedPerson,
  SceneLifecycle,
} from './types';

const COMPACT_BREAKPOINT_PX = 1024;
const JOYSTICK_RADIUS_PX = 32;
const DEFAULT_ASSET_BASE_URL = '/hall/';

interface PointerDragState {
  id: number;
  startX: number;
  startY: number;
  lastX: number;
  dragging: boolean;
}

interface JoystickDragState {
  id: number;
}

function getInitialCompact(): boolean {
  return typeof window !== 'undefined' ? window.innerWidth < COMPACT_BREAKPOINT_PX : false;
}

function getInitialPrefersReduced(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isUnsupportedError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'UNSUPPORTED'
  );
}

export function HallScene({
  layout = DEFAULT_HALL_LAYOUT,
  avatar = DEFAULT_LOCAL_AVATAR,
  assetBaseUrl = DEFAULT_ASSET_BASE_URL,
  reducedMotion,
  hideControls = false,
  onExit2D,
  onPhaseChange,
  onDebugHandle,
  onController,
  onStageKeyAction,
  onSlowDevice,
  runtimeLoader,
  className = '',
}: HallSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const joystickRef = useRef<HTMLDivElement | null>(null);

  const activeRuntimeRef = useRef<HallRuntime | null>(null);
  const lifecycleRef = useRef<SceneLifecycle | null>(null);
  const pointerDragRef = useRef<PointerDragState | null>(null);
  const joystickDragRef = useRef<JoystickDragState | null>(null);
  const hasThumbOffsetRef = useRef(false);

  const onPhaseChangeRef = useRef(onPhaseChange);
  onPhaseChangeRef.current = onPhaseChange;
  const onDebugHandleRef = useRef(onDebugHandle);
  onDebugHandleRef.current = onDebugHandle;
  const onControllerRef = useRef(onController);
  onControllerRef.current = onController;
  const onStageKeyActionRef = useRef(onStageKeyAction);
  onStageKeyActionRef.current = onStageKeyAction;
  const onSlowDeviceRef = useRef(onSlowDevice);
  onSlowDeviceRef.current = onSlowDevice;

  const [phase, setPhase] = useState<HallPhase>('loading');
  const [retryCount, setRetryCount] = useState(0);
  const [isCompact, setIsCompact] = useState<boolean>(getInitialCompact);
  const [prefersReduced, setPrefersReduced] = useState<boolean>(getInitialPrefersReduced);
  const [reducedOverride, setReducedOverride] = useState<boolean | null>(null);
  const [viewSheetOpen, setViewSheetOpen] = useState(false);
  const [thumbOffset, setThumbOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const isReducedMotion = reducedMotion ?? reducedOverride ?? prefersReduced;
  const isReducedMotionRef = useRef(isReducedMotion);
  isReducedMotionRef.current = isReducedMotion;

  const reportPhase = useCallback((next: HallPhase, errorMessage?: string) => {
    setPhase(next);
    onPhaseChangeRef.current?.(next, errorMessage);
  }, []);

  const cancelActiveGestures = useCallback(() => {
    const pointerDrag = pointerDragRef.current;
    if (pointerDrag) {
      pointerDragRef.current = null;
      try {
        if (canvasRef.current?.hasPointerCapture?.(pointerDrag.id)) {
          canvasRef.current.releasePointerCapture(pointerDrag.id);
        }
      } catch {
        // Ignore if pointer capture was already released or element detached.
      }
    }

    const joystickDrag = joystickDragRef.current;
    if (joystickDrag) {
      joystickDragRef.current = null;
      try {
        if (joystickRef.current?.hasPointerCapture?.(joystickDrag.id)) {
          joystickRef.current.releasePointerCapture(joystickDrag.id);
        }
      } catch {
        // Ignore if pointer capture was already released or element detached.
      }
    }

    if (hasThumbOffsetRef.current) {
      hasThumbOffsetRef.current = false;
      setThumbOffset({ x: 0, y: 0 });
    }
    activeRuntimeRef.current?.setJoystick(0, 0);
    activeRuntimeRef.current?.clearInput(true);
  }, []);

  // Observe container size so layout adapts to the hall container, not only window width.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateWidth = (width: number) => {
      if (width > 0) {
        setIsCompact(width < COMPACT_BREAKPOINT_PX);
      }
    };
    updateWidth(el.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        updateWidth(entry.contentRect.width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Follow OS prefers-reduced-motion changes.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReduced(mq.matches);
    const handleChange = (e: MediaQueryListEvent) => setPrefersReduced(e.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  // Sync reduced motion setting to active runtime without tearing down WebGL.
  useEffect(() => {
    activeRuntimeRef.current?.setReducedMotion(isReducedMotion);
  }, [isReducedMotion]);

  // Clear walk input and active gestures whenever the mobile View sheet opens.
  useEffect(() => {
    if (viewSheetOpen) {
      cancelActiveGestures();
    }
  }, [viewSheetOpen, cancelActiveGestures]);

  const showReadyHud = phase === 'ready' && !hideControls;
  const showJoystick = showReadyHud && isCompact;

  // Cancel any active joystick gesture when the compact joystick unmounts (e.g. 375 -> 1024 resize).
  useEffect(() => {
    if (!showJoystick) {
      cancelActiveGestures();
      return;
    }
    return () => {
      cancelActiveGestures();
    };
  }, [showJoystick, cancelActiveGestures]);

  // Main lazy runtime lifecycle.
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    const abortController = new AbortController();
    let unmounted = false;
    let hasStarted = false;
    let contextLostDuringLoad = false;

    const startOrResume = () => {
      const rt = activeRuntimeRef.current;
      if (!rt) return;
      if (!hasStarted) {
        hasStarted = true;
        rt.start();
      } else {
        rt.resume();
      }
    };

    const lifecycle = createSceneLifecycle({
      onStartLoop: startOrResume,
      onResumeLoop: startOrResume,
      onStopLoop: () => {
        activeRuntimeRef.current?.pause();
      },
      onClearInput: () => {
        cancelActiveGestures();
      },
    });
    lifecycleRef.current = lifecycle;

    const token = lifecycle.beginLoad();
    setPhase('loading');
    setViewSheetOpen(false);
    hasThumbOffsetRef.current = false;
    setThumbOffset({ x: 0, y: 0 });

    const load = async () => {
      try {
        const loader = runtimeLoader ?? (() => import('./sceneRuntime') as Promise<HallRuntimeModule>);
        const mod = await loader();

        const rt = await mod.createHallRuntime({
          canvas,
          stage,
          layout,
          avatar,
          assetBaseUrl,
          reducedMotion: isReducedMotionRef.current,
          signal: abortController.signal,
          onSlowDevice: () => onSlowDeviceRef.current?.(),
          onPhaseChange: (nextPhase, errorMessage) => {
            if (unmounted || !lifecycle.isCurrent(token)) return;
            if (nextPhase === 'context-lost') {
              if (!activeRuntimeRef.current) {
                contextLostDuringLoad = true;
              }
              lifecycle.setContextLost(true);
              cancelActiveGestures();
              reportPhase('context-lost', errorMessage);
            } else if (nextPhase === 'ready') {
              if (activeRuntimeRef.current && !contextLostDuringLoad) {
                lifecycle.setContextLost(false);
                reportPhase('ready', errorMessage);
              }
            } else if (nextPhase === 'error' || nextPhase === 'unsupported') {
              reportPhase(nextPhase, errorMessage);
            }
          },
        });

        if (unmounted || !lifecycle.isCurrent(token)) {
          rt.dispose();
          return;
        }

        activeRuntimeRef.current = rt;
        rt.setReducedMotion(isReducedMotionRef.current);

        const debugHandle: HallSceneHandle = {
          getSnapshot: () => rt.getSnapshot(),
          simulateContextLoss: () => rt.simulateContextLoss(),
          projectFloorPoint: (x: number, y: number) => rt.projectFloorPoint(x, y),
        };
        onDebugHandleRef.current?.(debugHandle);

        const controller: HallSceneController = {
          turn: (dir) => {
            const step = dir === 'left' ? TURN_BUTTON_STEP : dir === 'right' ? -TURN_BUTTON_STEP : dir;
            rt.turn(step);
          },
          recenter: () => rt.recenter(),
          setJoystick: (x, y) => rt.setJoystick(x, y),
          clearInput: (clearRoute) => rt.clearInput(clearRoute),
          pause: () => rt.pause(),
          resume: () => rt.resume(),
          setTables: (tablesMap: Record<string, string | null>) => rt.setTables?.(tablesMap),
          setAvatar: (nextAvatar: HallAvatarAppearance) => rt.setAvatar?.(nextAvatar),
          setSeated: (seated: readonly HallSeatedPerson[]) => rt.setSeated?.(seated),
          goToTable: (anchorId: string) => rt.goToTable?.(anchorId),
          walkToTable: (anchorId, done) => rt.walkToTable?.(anchorId, done) ?? false,
          sitDown: (anchorId, chair, done) => rt.sitDown?.(anchorId, chair, done) ?? false,
          onFrame: (cb: ((projection: HallFrameProjection) => void) | null) => rt.onFrame?.(cb),
          onTablePick: (cb: ((anchorId: string) => void) | null) => rt.onTablePick?.(cb),
          onNearestChange: (cb: ((anchorId: string | null) => void) | null) => rt.onNearestChange?.(cb),
        };
        onControllerRef.current?.(controller);

        const lost = contextLostDuringLoad || rt.getSnapshot().phase === 'context-lost';
        if (lost) {
          lifecycle.setContextLost(true);
          reportPhase('context-lost', 'WebGL context lost');
          return;
        }

        lifecycle.markReady(token);
        reportPhase('ready');

        if (document.hidden) {
          lifecycle.setHidden(true);
        } else {
          lifecycle.startLoop();
        }
      } catch (err) {
        if (unmounted || abortController.signal.aborted || !lifecycle.isCurrent(token)) {
          return;
        }
        reportPhase(isUnsupportedError(err) ? 'unsupported' : 'error');
      }
    };

    const handleVisibilityChange = () => {
      lifecycle.setHidden(document.hidden);
    };

    const handleWindowBlur = () => {
      cancelActiveGestures();
    };

    const handleDocumentFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Node && !stageRef.current?.contains(event.target)) {
        cancelActiveGestures();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('focusin', handleDocumentFocusIn);

    void load();

    return () => {
      unmounted = true;
      abortController.abort();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('focusin', handleDocumentFocusIn);
      cancelActiveGestures();
      lifecycle.dispose();
      if (lifecycleRef.current === lifecycle) {
        lifecycleRef.current = null;
      }
      if (activeRuntimeRef.current) {
        activeRuntimeRef.current.dispose();
        activeRuntimeRef.current = null;
      }
      onDebugHandleRef.current?.(null);
      onControllerRef.current?.(null);
    };
  }, [layout, avatar, assetBaseUrl, runtimeLoader, retryCount, reportPhase, cancelActiveGestures]);

  const handleRetry = useCallback(() => {
    setRetryCount((c) => c + 1);
  }, []);

  const handleTurnLeft = useCallback(() => {
    activeRuntimeRef.current?.turn(TURN_BUTTON_STEP);
  }, []);

  const handleTurnRight = useCallback(() => {
    activeRuntimeRef.current?.turn(-TURN_BUTTON_STEP);
  }, []);

  const handleRecenter = useCallback(() => {
    activeRuntimeRef.current?.recenter();
  }, []);

  const handleResetViewFromSheet = useCallback(() => {
    activeRuntimeRef.current?.recenter();
    setViewSheetOpen(false);
  }, []);

  const handleStageKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (viewSheetOpen) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        shouldIgnoreKeyboardTarget(
          target.tagName,
          target.isContentEditable,
          Boolean(target.closest('[role="dialog"], [role="alertdialog"]')),
        )
      ) {
        return;
      }

      if (e.key === '/') {
        e.preventDefault();
        onStageKeyActionRef.current?.('search');
        return;
      }

      if (e.code === 'KeyE' || e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        onStageKeyActionRef.current?.('preview');
        return;
      }

      if (phase !== 'ready') return;

      const rt = activeRuntimeRef.current;
      if (!rt) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        rt.clearInput(true);
        return;
      }

      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        rt.setKey('fast', true);
      }

      const moveKey = mapMovementKey(e.code);
      if (moveKey) {
        e.preventDefault();
        rt.setKey(moveKey, true);
        rt.setKey('fast', e.shiftKey);
      } else if (e.shiftKey) {
        rt.setKey('fast', true);
      }
    },
    [phase, viewSheetOpen],
  );

  const handleStageKeyUp = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    const rt = activeRuntimeRef.current;
    if (!rt) return;

    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      rt.setKey('fast', false);
    }

    const moveKey = mapMovementKey(e.code);
    if (moveKey) {
      rt.setKey(moveKey, false);
    }
    rt.setKey('fast', e.shiftKey);
  }, []);

  const handleStageBlur = useCallback(() => {
    cancelActiveGestures();
  }, [cancelActiveGestures]);

  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (phase !== 'ready' || viewSheetOpen || e.button > 0) return;
      pointerDragRef.current = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        dragging: false,
      };
      e.currentTarget.setPointerCapture?.(e.pointerId);
      stageRef.current?.focus({ preventScroll: true });
    },
    [phase, viewSheetOpen],
  );

  const handleCanvasPointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = pointerDragRef.current;
    if (!drag || drag.id !== e.pointerId) return;

    if (!drag.dragging && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > DRAG_THRESHOLD_PX) {
      drag.dragging = true;
    }

    if (drag.dragging) {
      activeRuntimeRef.current?.turn((e.clientX - drag.lastX) * DRAG_YAW_PER_PX);
      drag.lastX = e.clientX;
    }
  }, []);

  const handleCanvasPointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = pointerDragRef.current;
      pointerDragRef.current = null;
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture was already released.
        }
      }
      if (phase !== 'ready' || viewSheetOpen) return;
      if (!drag || drag.id !== e.pointerId) return;

      if (!drag.dragging) {
        const rt = activeRuntimeRef.current;
        if (rt?.handleCanvasTap) {
          rt.handleCanvasTap(e.clientX, e.clientY);
        } else {
          rt?.walkToClientPoint(e.clientX, e.clientY);
        }
      }
    },
    [phase, viewSheetOpen],
  );

  const clearCanvasPointer = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointerDragRef.current?.id === e.pointerId) {
      pointerDragRef.current = null;
    }
  }, []);

  const updateJoystickFromEvent = useCallback((clientX: number, clientY: number) => {
    const el = joystickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dx = clientX - rect.left - rect.width / 2;
    const dy = clientY - rect.top - rect.height / 2;
    const dist = Math.hypot(dx, dy);
    const scale = dist > JOYSTICK_RADIUS_PX ? JOYSTICK_RADIUS_PX / dist : 1;
    const isNonZero = dx !== 0 || dy !== 0;
    if (isNonZero || hasThumbOffsetRef.current) {
      hasThumbOffsetRef.current = isNonZero;
      setThumbOffset({ x: dx * scale, y: dy * scale });
    }
    const [vx, vy] = computeJoystickVector(dx, dy, JOYSTICK_RADIUS_PX);
    activeRuntimeRef.current?.setJoystick(vx, vy);
  }, []);

  const handleJoystickPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (phase !== 'ready' || viewSheetOpen) return;
      joystickDragRef.current = { id: e.pointerId };
      e.currentTarget.setPointerCapture?.(e.pointerId);
      updateJoystickFromEvent(e.clientX, e.clientY);
    },
    [phase, viewSheetOpen, updateJoystickFromEvent],
  );

  const handleJoystickPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (joystickDragRef.current?.id !== e.pointerId) return;
      updateJoystickFromEvent(e.clientX, e.clientY);
    },
    [updateJoystickFromEvent],
  );

  const resetJoystick = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (joystickDragRef.current?.id !== e.pointerId) return;
    joystickDragRef.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture was already released.
      }
    }
    if (hasThumbOffsetRef.current) {
      hasThumbOffsetRef.current = false;
      setThumbOffset({ x: 0, y: 0 });
    }
    activeRuntimeRef.current?.setJoystick(0, 0);
  }, []);

  const errorCopy =
    phase === 'context-lost'
      ? {
          title: '3D view interrupted',
          description: 'The graphics context was lost. Retry 3D or continue in the 2D table list.',
        }
      : phase === 'unsupported'
        ? {
            title: '3D hall unavailable',
            description: 'WebGL is unavailable in this browser. Continue in the 2D table list.',
          }
        : {
            title: 'Couldn’t load the reading hall',
            description: 'Check your connection and retry, or continue in the 2D table list.',
          };

  return (
    <div
      ref={containerRef}
      className={`relative isolate z-0 size-full overflow-hidden bg-surface select-none ${className}`}
    >
      {/* List view exit must precede the 3D stage in DOM/Tab order (WCAG 2.2 AA Focus Not Obscured). */}
      {showReadyHud && !isCompact && (
        <div className="pointer-events-none absolute right-6 bottom-6 z-20">
          <Button
            type="button"
            variant="secondary"
            className="pointer-events-auto"
            onClick={onExit2D}
          >
            <List className="size-4" aria-hidden="true" />
            <span>List view</span>
          </Button>
        </div>
      )}

      {showReadyHud && isCompact && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex items-center justify-between gap-2 px-3 sm:px-4">
          <div className="pointer-events-auto inline-flex min-h-11 max-w-44 items-center gap-2 rounded-2xl border border-line bg-surface-1 px-3 py-2">
            <MapPin className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate text-sm font-bold text-fg">Reading Hall</span>
          </div>
          <Button
            type="button"
            variant="secondary"
            className="pointer-events-auto shrink-0"
            onClick={onExit2D}
          >
            <List className="size-4" aria-hidden="true" />
            <span>List view</span>
          </Button>
        </div>
      )}

      {/* 3D stage */}
      <div
        ref={stageRef}
        role="application"
        tabIndex={phase === 'ready' ? 0 : -1}
        aria-label="3D reading hall. W A S D or arrow keys to walk, hold Shift to go faster, Escape to stop, Tab to leave."
        onKeyDown={handleStageKeyDown}
        onKeyUp={handleStageKeyUp}
        onBlur={handleStageBlur}
        className="relative size-full outline-none focus-visible:outline-2 focus-visible:outline-focus focus-visible:-outline-offset-2"
      >
        <canvas
          key={retryCount}
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={clearCanvasPointer}
          onLostPointerCapture={clearCanvasPointer}
          className="block size-full touch-none"
        />
      </div>

      {/* Desktop ready HUD */}
      {showReadyHud && !isCompact && (
        <>
          <div className="pointer-events-none absolute bottom-6 left-6 z-10 max-w-56 xl:max-w-xs">
            <div className="pointer-events-auto flex items-start gap-2 rounded-2xl border border-line bg-surface-1 px-4 py-3">
              <MapPin className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-fg">Reading Hall</p>
                <p className="text-xs text-fg-muted">Walk with WASD, arrows, or click.</p>
              </div>
            </div>
          </div>

          <div className="pointer-events-none absolute inset-x-6 bottom-6 z-10 flex justify-center">
            <div className="pointer-events-auto inline-flex items-center gap-2 rounded-2xl border border-line bg-surface-1 p-2">
              <span className="inline-flex items-center gap-1 px-2 text-xs text-fg-muted">
                <kbd className="rounded-lg border border-line bg-surface-2 px-2 py-1 text-xs font-bold text-fg">
                  WASD
                </kbd>
                <span>Move</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2 text-xs text-fg-muted">
                <kbd className="rounded-lg border border-line bg-surface-2 px-2 py-1 text-xs font-bold text-fg">
                  Shift
                </kbd>
                <span>Faster</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Turn left"
                title="Turn left"
                onClick={handleTurnLeft}
              >
                <RotateCcw className="size-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Turn right"
                title="Turn right"
                onClick={handleTurnRight}
              >
                <RotateCw className="size-4" aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" onClick={handleRecenter}>
                <span>Recenter</span>
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Phone/tablet ready HUD */}
      {showReadyHud && isCompact && (
        <>
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex items-end justify-between gap-2 px-2 sm:px-4">
            <Button
              type="button"
              variant="secondary"
              className="pointer-events-auto shrink-0"
              onClick={() => setViewSheetOpen(true)}
            >
              <Compass className="size-4" aria-hidden="true" />
              <span>View</span>
            </Button>

            <div
              ref={joystickRef}
              role="application"
              aria-label="Movement joystick. Drag to walk, push to the edge to move faster."
              onPointerDown={handleJoystickPointerDown}
              onPointerMove={handleJoystickPointerMove}
              onPointerUp={resetJoystick}
              onPointerCancel={resetJoystick}
              onLostPointerCapture={resetJoystick}
              className="pointer-events-auto relative flex h-20 w-20 shrink-0 items-center justify-center rounded-full border border-control bg-scrim touch-none select-none"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none block size-10 rounded-full bg-primary"
                style={{ transform: `translate(${thumbOffset.x}px, ${thumbOffset.y}px)` }}
              />
            </div>

            <Button
              type="button"
              variant="secondary"
              className="pointer-events-auto shrink-0"
              onClick={handleRecenter}
            >
              <span>Recenter</span>
            </Button>
          </div>

          <Sheet open={viewSheetOpen} onOpenChange={setViewSheetOpen}>
            <SheetContent side="bottom">
              <SheetHeader>
                <SheetTitle>View</SheetTitle>
                <SheetDescription>Turn the camera or adjust motion.</SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-2">
                <Button type="button" variant="secondary" onClick={handleTurnLeft}>
                  <RotateCcw className="size-4" aria-hidden="true" />
                  <span>Turn left</span>
                </Button>
                <Button type="button" variant="secondary" onClick={handleTurnRight}>
                  <RotateCw className="size-4" aria-hidden="true" />
                  <span>Turn right</span>
                </Button>
                <Button type="button" variant="secondary" onClick={handleResetViewFromSheet}>
                  <Compass className="size-4" aria-hidden="true" />
                  <span>Reset view</span>
                </Button>
              </div>
              <div className="flex items-center justify-between gap-4 border-t border-line pt-4">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-fg">Reduce motion</p>
                  <p className="text-xs text-fg-muted">Camera changes happen immediately.</p>
                </div>
                <Switch
                  aria-label="Reduce motion"
                  checked={isReducedMotion}
                  onCheckedChange={setReducedOverride}
                />
              </div>
            </SheetContent>
          </Sheet>
        </>
      )}

      {/* Loading overlay */}
      {phase === 'loading' && !hideControls && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-scrim p-4">
          <Card
            role="status"
            aria-live="polite"
            className="flex w-full max-w-md flex-col items-start gap-4"
          >
            <CardTitle>Loading reading hall…</CardTitle>
            <p className="text-sm text-fg-muted">
              Preparing the sunlit library floor and local view.
            </p>
            <Button type="button" variant="secondary" onClick={onExit2D}>
              Switch to 2D list
            </Button>
          </Card>
        </div>
      )}

      {/* Error / context-lost / unsupported overlay */}
      {(phase === 'error' || phase === 'context-lost' || phase === 'unsupported') && !hideControls && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-scrim p-4">
          <Card role="alert" className="flex w-full max-w-md flex-col items-start gap-4">
            <div className="inline-flex items-center gap-2 rounded-xl bg-danger-tint px-3 py-2 text-sm font-bold text-danger">
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              <span>{errorCopy.title}</span>
            </div>
            <p className="text-sm text-fg-muted">{errorCopy.description}</p>
            <div className="flex flex-wrap items-center gap-2">
              {phase !== 'unsupported' && (
                <Button type="button" variant="default" onClick={handleRetry}>
                  Retry 3D
                </Button>
              )}
              <Button type="button" variant="secondary" onClick={onExit2D}>
                Continue in 2D
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
