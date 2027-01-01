import * as React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { Card, CardTitle } from '../../../components/ui/card';
import {
  HallScene,
  computeJoystickVector,
  type HallAvatarAppearance,
  type HallFrameProjection,
  type HallPhase,
  type HallSampleLayout,
  type HallSceneController,
  type HallSeatedPerson,
} from '../../hall';
import {
  HallOverlay,
  type HallFriendItem,
  type HallSearchScope,
  type HallTableItem,
} from '../../hall-overlay';
import { placeTag, type Box } from './placeTag';
import type { HallStageProps, HallTable } from './types';

const JOYSTICK_RADIUS_PX = 32;
const BLANK_HALL_LAYOUT: HallSampleLayout = {
  subject: 'Reading Hall',
  tables: {},
  spawn: [-0.1, -6.3, 180],
  views: {
    hero: { eye: [0.28, -10.62, 1.9], look: [-0.58, 2.0, 0.6], fov: 45 },
    heroPhone: { eye: [0.28, -10.62, 2.05], look: [-1.3, 0.0, 0.75], fov: 62 },
  },
};

function mapRoomStateToPhase(state: HallTable['state']): HallTableItem['phase'] {
  switch (state) {
    case 'focusing':
      return 'focus';
    case 'break':
      return 'break';
    case 'open':
      return 'open';
  }
}

function toHallAvatar(look: HallStageProps['prefs']['look']): HallAvatarAppearance {
  return {
    skin: look.skin,
    face: look.face,
    body: look.body,
    hair: look.hair,
    hairColor: look.hairColor,
    tips: look.tips,
    top: look.top,
    topColor: look.topColor,
    bottom: look.bottom,
    bottomColor: look.bottomColor,
    acc: [...look.acc],
    shoes: look.shoes,
    packColor: look.packColor,
    hatColor: look.hatColor,
    set: 'set' in look ? look.set : undefined,
    way: 'way' in look ? look.way : undefined,
    cut: 'cut' in look ? look.cut : undefined,
  };
}

export const HallStage: React.FC<HallStageProps> = ({
  tables,
  friends,
  prefs,
  preview,
  entry,
  entryControls,
  currentSession,
  onLeaveCurrentTable,
  roomsStatus,
  online,
  paused,
  reducedMotion,
  selfName,
  tableSearch,
  onTableSearch,
  onClearFilters,
  openRoomId,
  onOpenRoom,
  onOpenRoomPage,
  startRoomId,
  entryNote,
  panel,
  onPanel,
  slots,
  nav,
  onNavigate,
  onListView,
  onSit,
  onWatch,
  onOpenProfile,
  onFriendsWanted,
  onVisibility,
  onEditLook,
  onRetry,
  onReady,
  onUnsupported,
}) => {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const stageRegionRef = React.useRef<HTMLDivElement | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);
  const tagRef = React.useRef<HTMLDivElement | null>(null);
  const tagObserverRef = React.useRef<ResizeObserver | null>(null);
  const chipRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map());
  const joystickRef = React.useRef<HTMLDivElement | null>(null);
  const joystickDragRef = React.useRef<{ id: number } | null>(null);
  const hasThumbOffsetRef = React.useRef(false);

  const controllerRef = React.useRef<HallSceneController | null>(null);
  const lastProjectionRef = React.useRef<HallFrameProjection | null>(null);
  const initialLookRef = React.useRef<HallAvatarAppearance>(toHallAvatar(prefs.look));
  const tablesRef = React.useRef(tables);
  tablesRef.current = tables;
  // The scene keeps the callbacks it is given once, so they read the current props from here.
  const openRef = React.useRef({ onOpenRoom, onPanel });
  openRef.current = { onOpenRoom, onPanel };
  const attemptedVisibilityRef = React.useRef<'public' | 'private'>('private');

  // Reduce motion: the system setting until the switch is used, for this visit only.
  const [motionChoice, setMotionChoice] = React.useState<boolean | null>(null);
  const [systemReduced] = React.useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const motionReduced = motionChoice ?? (reducedMotion || systemReduced);
  const motionReducedRef = React.useRef(motionReduced);
  motionReducedRef.current = motionReduced;
  // The room of the table being walked to.
  const [walkRoomId, setWalkRoomId] = React.useState<string | null>(null);
  const walkRoomIdRef = React.useRef(walkRoomId);
  walkRoomIdRef.current = walkRoomId;

  const [controllerReady, setControllerReady] = React.useState(false);
  const [scenePhase, setScenePhase] = React.useState<HallPhase>('loading');
  const [sceneRetryKey, setSceneRetryKey] = React.useState(0);
  const [nearestAnchorId, setNearestAnchorId] = React.useState<string | null>(null);
  const [slowLoad, setSlowLoad] = React.useState(false);
  const [slowDeviceNotice, setSlowDeviceNotice] = React.useState(false);
  const [searchDropdownOpen, setSearchDropdownOpen] = React.useState(false);
  const [friendQuery, setFriendQuery] = React.useState('');
  const [visibilityPending, setVisibilityPending] = React.useState(false);
  const [visibilityError, setVisibilityError] = React.useState<string | null>(null);
  const [thumbOffset, setThumbOffset] = React.useState({ x: 0, y: 0 });
  const [isCompact, setIsCompact] = React.useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? !window.matchMedia('(min-width: 1024px)').matches
      : false,
  );
  const [isTabHidden, setIsTabHidden] = React.useState(() =>
    typeof document !== 'undefined' ? document.hidden : false,
  );
  const startedAtRoomRef = React.useRef(false);
  const readyNotifiedRef = React.useRef(false);
  const unsupportedNotifiedRef = React.useRef(false);

  // Track container size for compact / desktop breakpoint.
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = (w: number) => {
      if (w > 0) setIsCompact(w < 1024);
    };
    update(el.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const entryRect = entries[0]?.contentRect;
      if (entryRect) update(entryRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Track document visibility for pausing.
  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setIsTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // 6-second slow loading notice.
  React.useEffect(() => {
    if (scenePhase !== 'loading' && roomsStatus !== 'loading') {
      setSlowLoad(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowLoad(true), 6000);
    return () => window.clearTimeout(timer);
  }, [scenePhase, roomsStatus]);

  // Focus the hall region on mount.
  React.useEffect(() => {
    stageRegionRef.current?.focus({ preventScroll: true });
  }, []);

  // Move focus to the 3D stage once ready if focus has not moved away.
  React.useEffect(() => {
    // A failed scene counts too: search and Friends still need their data.
    if ((scenePhase === 'ready' || scenePhase === 'error') && !readyNotifiedRef.current) {
      readyNotifiedRef.current = true;
      onReady();
    }
    if (scenePhase === 'ready') {
      const active = document.activeElement;
      if (!active || active === document.body || active === stageRegionRef.current) {
        const appEl = stageRegionRef.current?.querySelector<HTMLElement>('[role="application"]');
        appEl?.focus({ preventScroll: true });
      }
    }
  }, [scenePhase, onReady]);

  // Report unsupported WebGL once.
  React.useEffect(() => {
    if (scenePhase === 'unsupported' && !unsupportedNotifiedRef.current) {
      unsupportedNotifiedRef.current = true;
      onUnsupported();
    }
  }, [scenePhase, onUnsupported]);

  // Pause / resume runtime based on props, tab visibility, Edit avatar, or mobile bottom sheet.
  React.useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const shouldPause =
      paused || isTabHidden || panel === 'avatar' || (panel !== null && isCompact);
    if (shouldPause) {
      ctrl.pause();
    } else {
      ctrl.resume();
    }
  }, [paused, isTabHidden, panel, isCompact, controllerReady]);

  // Escape, another panel or a hidden hall ends a walk to a table.
  React.useEffect(() => {
    if (!walkRoomId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') controllerRef.current?.clearInput(true);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [walkRoomId]);

  React.useEffect(() => {
    if ((panel !== null || paused) && walkRoomIdRef.current) controllerRef.current?.clearInput(true);
  }, [panel, paused]);

  // Sync table plates in place.
  React.useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const plateMap: Record<string, string | null> = {};
    for (const table of tables) {
      if (table.anchorId) {
        plateMap[table.anchorId] = table.title;
      }
    }
    ctrl.setTables(plateMap);
  }, [tables, controllerReady]);

  // Sync seated people in place.
  React.useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const seated: HallSeatedPerson[] = [];
    for (const table of tables) {
      if (!table.anchorId || !table.seats) continue;
      for (const seat of table.seats) {
        const chair = Math.max(0, Number.parseInt(seat.seatId.slice(1), 10) - 1);
        if (Number.isFinite(chair)) {
          seated.push({ anchorId: table.anchorId, chair });
        }
      }
    }
    ctrl.setSeated(seated);
  }, [tables, controllerReady]);

  // Sync avatar look in place.
  React.useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    ctrl.setAvatar(toHallAvatar(prefs.look));
  }, [prefs.look, controllerReady]);

  // Jump beside startRoomId once when ready.
  React.useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl || !controllerReady || startedAtRoomRef.current || !startRoomId) return;
    const target = tables.find((t) => t.roomId === startRoomId && t.anchorId !== null);
    if (target?.anchorId) {
      startedAtRoomRef.current = true;
      ctrl.goToTable(target.anchorId);
    }
  }, [startRoomId, tables, controllerReady]);

  const nearestTable = React.useMemo(() => {
    if (!nearestAnchorId) return null;
    return tables.find((t) => t.anchorId === nearestAnchorId) ?? null;
  }, [tables, nearestAnchorId]);

  const activeTagTable = React.useMemo(() => {
    const walkedTo = walkRoomId && tables.find((t) => t.roomId === walkRoomId && t.anchorId !== null);
    if (walkedTo) return walkedTo;
    if (openRoomId) {
      const openPlaced = tables.find((t) => t.roomId === openRoomId && t.anchorId !== null);
      if (openPlaced) return openPlaced;
    }
    return nearestTable;
  }, [walkRoomId, openRoomId, tables, nearestTable]);

  const hasFilters = React.useMemo(
    () => tableSearch.trim() !== '' || tables.some((t) => !t.matches),
    [tableSearch, tables],
  );

  const chipTables = React.useMemo(() => {
    if (isCompact) return [];
    return tables
      .filter(
        (t) =>
          t.anchorId !== null &&
          t.roomId !== activeTagTable?.roomId &&
          (!hasFilters || t.matches),
      )
      .slice(0, 4);
  }, [tables, isCompact, activeTagTable, hasFilters]);

  const activeTagTableRef = React.useRef(activeTagTable);
  activeTagTableRef.current = activeTagTable;
  const chipTablesRef = React.useRef(chipTables);
  chipTablesRef.current = chipTables;
  const isCompactRef = React.useRef(isCompact);
  isCompactRef.current = isCompact;

  const applyFrameProjection = React.useCallback((projection: HallFrameProjection) => {
    lastProjectionRef.current = projection;
    const container = containerRef.current;
    const width = container?.clientWidth || 1024;
    const height = container?.clientHeight || 768;
    // The side margin of the bars.
    const sidePad = isCompactRef.current ? 12 : 24;

    const origin = container?.getBoundingClientRect();
    const hud = (name: string) =>
      container?.querySelector<HTMLElement>(`[data-hall-${name}-hud="true"]`)?.getBoundingClientRect();
    const topHud = hud('top');
    const bottomHud = hud('bottom');
    const free = {
      left: sidePad,
      top: topHud && origin ? topHud.bottom - origin.top + 8 : 8,
      right: width - sidePad,
      bottom: bottomHud && origin && bottomHud.height > 0 ? bottomHud.top - origin.top - 8 : height - 8,
    };
    const avoid: Box[] = projection.self ? [projection.self] : [];

    let tagBox: Box | null = null;
    const tagEl = tagRef.current;
    const tagTable = activeTagTableRef.current;
    const tagAnchor = tagTable?.anchorId ? projection.anchors[tagTable.anchorId] : undefined;
    if (tagEl && tagAnchor) {
      const place = (compact: boolean, aboveOnly: boolean) => {
        if (compact) tagEl.dataset.compact = 'true';
        else delete tagEl.dataset.compact;
        return placeTag({
          anchor: tagAnchor,
          w: tagEl.offsetWidth,
          h: tagEl.offsetHeight,
          free,
          avoid,
          heads: tagAnchor.heads,
          aboveOnly,
        });
      };
      const hidden = !isCompactRef.current && (!tagAnchor.visible || tagAnchor.occluded);
      tagBox = hidden
        ? null
        : (place(false, true) ?? place(true, true) ?? place(false, false) ?? place(true, false));
      if (tagBox) {
        tagEl.style.transform = `translate3d(${Math.round(tagBox.left)}px, ${Math.round(tagBox.top)}px, 0)`;
      }
      tagEl.style.opacity = tagBox ? '1' : '0';
      tagEl.style.pointerEvents = tagBox ? 'auto' : 'none';
      tagEl.style.visibility = tagBox ? 'visible' : 'hidden';
    }

    const placedBoxes: Box[] = tagBox ? [tagBox, ...avoid] : [...avoid];

    const sortedChips = [...chipTablesRef.current].sort((a, b) => {
      const da = a.anchorId ? (projection.anchors[a.anchorId]?.distance ?? Infinity) : Infinity;
      const db = b.anchorId ? (projection.anchors[b.anchorId]?.distance ?? Infinity) : Infinity;
      return da - db;
    });

    for (const chipTable of sortedChips) {
      const el = chipRefs.current.get(chipTable.roomId);
      if (!el) continue;
      const anchor = chipTable.anchorId ? projection.anchors[chipTable.anchorId] : undefined;
      if (!anchor || !anchor.visible || anchor.occluded) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        continue;
      }
      const cw = el.offsetWidth || 140;
      const ch = el.offsetHeight || 36;
      const box = placeTag({
        anchor,
        w: cw,
        h: ch,
        free,
        avoid: placedBoxes,
        heads: anchor.heads,
        aboveOnly: true,
      });
      // A chip that would have to move far from its table is dropped instead.
      if (!box || Math.abs(box.left + cw / 2 - anchor.x) > cw) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
      } else {
        placedBoxes.push(box);
        el.style.transform = `translate3d(${Math.round(box.left)}px, ${Math.round(box.top)}px, 0)`;
        el.style.opacity = '1';
        el.style.pointerEvents = 'auto';
      }
    }
  }, []);

  // Place a tag again when it mounts or changes size: the scene sends no frame for that.
  const setTagRef = React.useCallback(
    (el: HTMLDivElement | null) => {
      tagRef.current = el;
      tagObserverRef.current?.disconnect();
      if (!el || typeof ResizeObserver === 'undefined') return;
      tagObserverRef.current = new ResizeObserver(() => {
        if (lastProjectionRef.current) applyFrameProjection(lastProjectionRef.current);
      });
      tagObserverRef.current.observe(el);
    },
    [applyFrameProjection],
  );

  React.useLayoutEffect(() => {
    if (lastProjectionRef.current) {
      applyFrameProjection(lastProjectionRef.current);
    }
  }, [activeTagTable, chipTables, panel, isCompact, applyFrameProjection]);

  const handleController = React.useCallback(
    (ctrl: HallSceneController | null) => {
      controllerRef.current = ctrl;
      setControllerReady(Boolean(ctrl));
      setWalkRoomId(null);
      if (!ctrl) return;
      ctrl.onTablePick((anchorId) => {
        // Another table ends the walk, with or without a room of its own.
        if (walkRoomIdRef.current) ctrl.clearInput(true);
        const hit = tablesRef.current.find((t) => t.anchorId === anchorId);
        if (!hit) return;
        const open = () => {
          openRef.current.onOpenRoom(hit.roomId);
          openRef.current.onPanel('preview');
        };
        const walking =
          !motionReducedRef.current &&
          ctrl.walkToTable?.(anchorId, (arrived) => {
            walkRoomIdRef.current = null;
            setWalkRoomId(null);
            const stillThere = tablesRef.current.some((t) => t.roomId === hit.roomId && t.anchorId === anchorId);
            if (arrived && stillThere) open();
          });
        if (walking) {
          walkRoomIdRef.current = hit.roomId;
          setWalkRoomId(hit.roomId);
        } else {
          open();
        }
      });
      ctrl.onNearestChange((anchorId) => {
        setNearestAnchorId(anchorId);
      });
      ctrl.onFrame(applyFrameProjection);
    },
    [applyFrameProjection],
  );

  const handleStageKeyAction = React.useCallback(
    (action: 'search' | 'preview') => {
      if (action === 'search') {
        searchInputRef.current?.focus();
        setSearchDropdownOpen(true);
      } else if (action === 'preview') {
        const target = activeTagTableRef.current;
        if (target) {
          onOpenRoom(target.roomId);
          onPanel('preview');
        }
      }
    },
    [onOpenRoom, onPanel],
  );

  const updateJoystickFromEvent = React.useCallback((clientX: number, clientY: number) => {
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
    controllerRef.current?.setJoystick(vx, vy);
  }, []);

  const resetJoystick = React.useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (joystickDragRef.current?.id !== e.pointerId) return;
    joystickDragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if capture already released.
    }
    if (hasThumbOffsetRef.current) {
      hasThumbOffsetRef.current = false;
      setThumbOffset({ x: 0, y: 0 });
    }
    controllerRef.current?.setJoystick(0, 0);
  }, []);

  const overlayTables = React.useMemo<HallTableItem[]>(
    () =>
      tables.map((t) => ({
        roomId: t.roomId,
        title: t.title,
        subject: t.topic ?? '',
        description: t.description ?? undefined,
        onlineCount: t.online,
        maxCapacity: t.capacity,
        phase: mapRoomStateToPhase(t.state),
        matches: t.matches,
        hostName: t.hostName,
        visibility: 'public',
        anchor: t.anchorId ? { xPct: 50, yPct: 50 } : undefined,
      })),
    [tables],
  );

  const overlayFriends = React.useMemo<HallFriendItem[]>(
    () =>
      friends.list.map((f) => ({
        userId: f.userId,
        displayName: f.displayName,
        canDiscoverTable: f.table !== null,
        table: f.table
          ? { roomId: f.table.roomId, title: f.table.title, visibility: 'public', isActive: true }
          : null,
      })),
    [friends.list],
  );

  const chipOverlayTables = React.useMemo<HallTableItem[]>(() => {
    const byId = new Map(overlayTables.map((t) => [t.roomId, t]));
    return chipTables
      .map((t) => byId.get(t.roomId))
      .filter((t): t is HallTableItem => Boolean(t));
  }, [chipTables, overlayTables]);

  const setChipRef = React.useCallback((roomId: string, el: HTMLButtonElement | null) => {
    if (el) {
      chipRefs.current.set(roomId, el);
    } else {
      chipRefs.current.delete(roomId);
    }
  }, []);

  const handleSearchScopeChange = React.useCallback(
    (scope: HallSearchScope) => {
      if (scope === 'friends') {
        onFriendsWanted(true);
      }
    },
    [onFriendsWanted],
  );

  const handleActivePanelChange = React.useCallback(
    (next: HallStageProps['panel']) => {
      if (next === 'friends') {
        onFriendsWanted(true);
      }
      onPanel(next);
    },
    [onFriendsWanted, onPanel],
  );

  const handleVisibilityChange = React.useCallback(
    async (next: 'public' | 'private') => {
      attemptedVisibilityRef.current = next;
      setVisibilityPending(true);
      setVisibilityError(null);
      try {
        await onVisibility(next);
      } catch (err) {
        setVisibilityError(err instanceof Error ? err.message : 'Could not update visibility.');
      } finally {
        setVisibilityPending(false);
      }
    },
    [onVisibility],
  );

  const handleSceneRetry = React.useCallback(() => {
    setScenePhase('loading');
    setSceneRetryKey((k) => k + 1);
    onRetry();
  }, [onRetry]);

  const movementSlot = (
    <div
      ref={joystickRef}
      role="application"
      aria-label="Movement joystick. Drag to walk, push to the edge to move faster."
      onPointerDown={(e) => {
        if (scenePhase !== 'ready') return;
        joystickDragRef.current = { id: e.pointerId };
        e.currentTarget.setPointerCapture?.(e.pointerId);
        updateJoystickFromEvent(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (joystickDragRef.current?.id !== e.pointerId) return;
        updateJoystickFromEvent(e.clientX, e.clientY);
      }}
      onPointerUp={resetJoystick}
      onPointerCancel={resetJoystick}
      onLostPointerCapture={resetJoystick}
      className="pointer-events-auto relative flex h-[64px] w-[64px] sm:h-[80px] sm:w-[80px] shrink-0 items-center justify-center rounded-full border border-control bg-scrim touch-none select-none"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none block size-[32px] sm:size-[40px] rounded-full bg-primary"
        style={{ transform: `translate(${thumbOffset.x}px, ${thumbOffset.y}px)` }}
      />
    </div>
  );

  const sceneStatusOverlay = (
    <>
      {(scenePhase === 'loading' || roomsStatus === 'loading') && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
          <Card role="status" aria-live="polite" className="pointer-events-auto max-w-sm space-y-3">
            <CardTitle>
              {slowLoad
                ? 'Still loading. You can keep browsing in List view.'
                : 'Opening the reading hall…'}
            </CardTitle>
            <a
              href="#list-view"
              onClick={(e) => {
                e.preventDefault();
                onListView();
              }}
              className="inline-flex min-h-11 items-center font-bold text-primary underline enabled:hover:text-fg"
            >
              Use List view
            </a>
          </Card>
        </div>
      )}

      {(scenePhase === 'error' || scenePhase === 'context-lost') && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
          <Card role="alert" className="pointer-events-auto max-w-sm space-y-3">
            <div className="inline-flex items-center gap-2 rounded-xl bg-danger-tint px-3 py-2 text-sm font-bold text-danger">
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              <span>Couldn’t load the reading hall.</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="default" onClick={handleSceneRetry}>
                Try again
              </Button>
              <Button type="button" variant="secondary" onClick={onListView}>
                Use List view
              </Button>
            </div>
          </Card>
        </div>
      )}

      {slowDeviceNotice && scenePhase === 'ready' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-24 z-10 flex justify-center p-4">
          <Card role="status" className="pointer-events-auto flex items-center gap-3 p-3">
            <span className="text-sm text-fg">3D view is running slowly.</span>
            <a
              href="#list-view"
              onClick={(e) => {
                e.preventDefault();
                onListView();
              }}
              className="inline-flex min-h-11 items-center font-bold text-primary underline enabled:hover:text-fg"
            >
              Use List view
            </a>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setSlowDeviceNotice(false)}
            >
              Dismiss
            </Button>
          </Card>
        </div>
      )}
    </>
  );

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-surface">
      <HallOverlay
        view="hall"
        stageRef={stageRegionRef}
        sceneSlot={
          <HallScene
            key={sceneRetryKey}
            layout={BLANK_HALL_LAYOUT}
            avatar={initialLookRef.current}
            reducedMotion={motionReduced}
            hideControls
            onExit2D={onListView}
            onPhaseChange={(phase) => setScenePhase(phase)}
            onController={handleController}
            onStageKeyAction={handleStageKeyAction}
            onSlowDevice={() => setSlowDeviceNotice(true)}
          />
        }
        sceneStatusOverlay={sceneStatusOverlay}
        movementSlot={movementSlot}
        selectedRoomId={activeTagTable?.roomId ?? null}
        selectedTableSeats={activeTagTable ? activeTagTable.seats : undefined}
        chipTables={chipOverlayTables}
        setChipRef={setChipRef}
        tagRef={setTagRef}
        tables={overlayTables}
        friends={overlayFriends}
        preview={preview}
        actionState={entry}
        entryControls={entryControls}
        currentSession={currentSession}
        tableDiscovery={{
          status:
            roomsStatus === 'loading'
              ? 'pending'
              : roomsStatus === 'error'
                ? 'error'
                : 'idle',
        }}
        friendDiscovery={{
          status:
            friends.status === 'loading'
              ? 'pending'
              : friends.status === 'error' && friends.list.length === 0
                ? 'error'
                : 'idle',
        }}
        tableQuery={tableSearch}
        friendQuery={friendQuery}
        activePanel={panel}
        myTableVisibility={prefs.visibility}
        myTableVisibilityPending={visibilityPending}
        myTableVisibilityError={visibilityError}
        onRetryMyTableVisibility={() => void handleVisibilityChange(attemptedVisibilityRef.current)}
        selfLabel={selfName}
        reducedMotion={motionReduced}
        keyboard="stage"
        sharedWalking={false}
        online={online}
        roomsStatus={roomsStatus}
        friendsStatus={friends.status}
        prefsStatus={prefs.status}
        entryNote={entryNote}
        hasFilters={hasFilters}
        searchInputRef={searchInputRef}
        searchDropdownOpen={searchDropdownOpen}
        onSearchDropdownOpenChange={setSearchDropdownOpen}
        onSearchScopeChange={handleSearchScopeChange}
        quickStudySlot={slots.quickStudy}
        studyPlanSlot={slots.studyPlan}
        filtersSlot={slots.filters}
        trendingSlot={slots.trending}
        pagerSlot={slots.pager}
        notificationsSlot={slots.notifications}
        rejoinSlot={slots.rejoin}
        navItems={nav}
        onNavigateItem={onNavigate}
        onSelect={(roomId) => onOpenRoom(roomId)}
        onPreview={(roomId) => onOpenRoom(roomId)}
        onSit={onSit}
        onWatch={onWatch}
        onEditAvatar={onEditLook}
        onViewChange={(nextView) => {
          if (nextView === 'list') onListView();
        }}
        onPanelChange={(open) => {
          if (!open) onPanel(null);
        }}
        onActivePanelChange={handleActivePanelChange}
        onQuickStudy={() => {}}
        onRecenter={() => controllerRef.current?.recenter()}
        onTurnCamera={(dir) => controllerRef.current?.turn(dir)}
        onNavigate={(dest) => onNavigate(dest)}
        onOpenFriendProfile={onOpenProfile}
        onFindStudyBuddies={() => onNavigate('people')}
        onOtherTables={() => {
          onPanel(null);
          searchInputRef.current?.focus();
          setSearchDropdownOpen(true);
        }}
        onRetryTables={onRetry}
        onRetryFriends={onRetry}
        onRetryPreview={onRetry}
        onLeaveCurrentTable={() => onLeaveCurrentTable?.()}
        onMyTableVisibilityChange={(next) => void handleVisibilityChange(next)}
        onReducedMotionChange={setMotionChoice}
        onTableQueryChange={onTableSearch}
        onFriendQueryChange={setFriendQuery}
        onClearFilters={onClearFilters}
        onCreateRoom={() => onNavigate('rooms')}
        onOpenRoomPage={onOpenRoomPage}
      />
    </div>
  );
};
