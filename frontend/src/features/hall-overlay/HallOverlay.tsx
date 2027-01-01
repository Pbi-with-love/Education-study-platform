import * as React from 'react';
import { BookOpen, Compass, Eye, List, MapPin, Search, Users } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { cn } from '../../lib/utils';
import { SeatOverflow } from '../hall/SeatOverflow';
import { DRAWN_CHAIRS, overflowSeats, seatIndex } from '../hall/seatIndex';
import { HallListView } from './HallListView';
import { HallPanels } from './HallPanels';
import {
  dedupeTables,
  filterFriends,
  filterTables,
  formatOccupancy,
  friendLocationLabel,
  getAvatarInitials,
  getPermittedFriendTable,
  resolvePreviewModel,
} from './rules';
import type {
  HallLayout,
  HallOverlayProps,
  HallPanel,
  HallSearchScope,
  HallStudyPlanItem,
} from './types';

function clampAnchorPct(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

const DEFAULT_STUDY_PLAN: readonly HallStudyPlanItem[] = [];

function formatTagPeople(
  seats: readonly { seatId: string; name: string | null }[] | null | undefined,
): string | null {
  if (seats === undefined) return null;
  if (seats === null) return 'Updating…';
  const chairs = seats.filter((seat) => seatIndex(seat.seatId) < DRAWN_CHAIRS);
  if (chairs.length === 0) return null;
  const named = chairs.map((s) => s.name).filter((n): n is string => Boolean(n && n.trim()));
  const unnamedCount = chairs.length - named.length;
  if (named.length === 0) {
    return `${unnamedCount} ${unnamedCount === 1 ? 'person' : 'people'}`;
  }
  if (unnamedCount === 0) {
    return named.join(', ');
  }
  return `${named.join(', ')}, and ${unnamedCount} ${unnamedCount === 1 ? 'other' : 'others'}`;
}

type PanelTrigger = HTMLElement | 'preview' | 'view';

export const HallOverlay: React.FC<HallOverlayProps> = ({
  view,
  canSwitchToHall = true,
  layout,
  sceneSlot,
  movementSlot,
  selectedRoomId,
  selectedFriendId = null,
  tables,
  friends,
  preview,
  actionState,
  entryControls,
  currentSession = null,
  tableDiscovery = { status: 'idle' },
  friendDiscovery = { status: 'idle' },
  tableQuery: controlledTableQuery,
  subjectFilter: controlledSubjectFilter,
  friendQuery: controlledFriendQuery,
  activePanel: controlledActivePanel,
  initialPanel = null,
  myTableVisibility,
  myTableVisibilityPending,
  myTableVisibilityError,
  onRetryMyTableVisibility,
  selfLabel,
  reducedMotion = false,
  hasWalked = false,
  studyPlanItems: controlledStudyPlanItems,
  onToggleStudyPlanItem,
  onAddStudyPlanItem,
  onSelect,
  onPreview,
  onSit,
  onWatch,
  onEditAvatar,
  onViewChange,
  onPanelChange,
  onActivePanelChange,
  onQuickStudy,
  onRecenter,
  onTurnCamera,
  onNavigate,
  onOpenFriendProfile,
  onFindStudyBuddies,
  onOtherTables,
  onRetryTables,
  onRetryFriends,
  onRetryPreview,
  onLeaveCurrentTable,
  onMyTableVisibilityChange,
  onReducedMotionChange,
  onTableQueryChange,
  onSubjectFilterChange,
  onFriendQueryChange,
  quickStudySlot,
  studyPlanSlot,
  filtersSlot,
  trendingSlot,
  pagerSlot,
  notificationsSlot,
  rejoinSlot,
  navItems,
  onNavigateItem,
  tagRef,
  keyboard = 'window',
  sharedWalking = false,
  selectedTableSeats,
  chipTables,
  setChipRef,
  online = true,
  roomsStatus = 'ready',
  friendsStatus,
  prefsStatus,
  entryNote,
  onClearFilters,
  onCreateRoom,
  onOpenRoomPage,
  searchInputRef: externalSearchInputRef,
  searchDropdownOpen: controlledSearchDropdownOpen,
  onSearchDropdownOpenChange,
  onSearchScopeChange,
  hasFilters = false,
  sceneStatusOverlay,
  stageRef,
}) => {
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const [detectedLayout, setDetectedLayout] = React.useState<HallLayout>(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(min-width: 1024px)').matches ? 'desktop' : 'phone';
    }
    return 'desktop';
  });
  const [isShortHeight, setIsShortHeight] = React.useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight < 640 : false,
  );

  React.useEffect(() => {
    if (layout) return;
    const syncFromMedia = () => {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        setDetectedLayout(window.matchMedia('(min-width: 1024px)').matches ? 'desktop' : 'phone');
      }
    };
    const el = rootRef.current;
    if (el && typeof ResizeObserver !== 'undefined') {
      const update = (w: number, h: number) => {
        if (w > 0) setDetectedLayout(w >= 1024 ? 'desktop' : 'phone');
        else syncFromMedia();
        if (h > 0) setIsShortHeight(h < 640);
      };
      const rect = el.getBoundingClientRect();
      update(rect.width, rect.height);
      const observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (entry) update(entry.contentRect.width, entry.contentRect.height);
      });
      observer.observe(el);
      return () => observer.disconnect();
    }
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setDetectedLayout(mq.matches ? 'desktop' : 'phone');
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  });

  const effectiveLayout = layout ?? detectedLayout;
  const isDesktop = effectiveLayout === 'desktop';

  const [internalTableQuery, setInternalTableQuery] = React.useState('');
  const [internalSubjectFilter, setInternalSubjectFilter] = React.useState('All');
  const [internalFriendQuery, setInternalFriendQuery] = React.useState('');
  const [internalPanel, setInternalPanel] = React.useState<HallPanel | null>(initialPanel);
  const [internalPlanItems, setInternalPlanItems] = React.useState<readonly HallStudyPlanItem[]>(
    DEFAULT_STUDY_PLAN,
  );
  const [searchScope, setSearchScopeState] = React.useState<HallSearchScope>('tables');
  const [internalSearchDropdownOpen, setInternalSearchDropdownOpen] = React.useState(false);
  const [searchInputFocused, setSearchInputFocused] = React.useState(false);

  const searchDropdownOpen =
    controlledSearchDropdownOpen !== undefined
      ? controlledSearchDropdownOpen
      : internalSearchDropdownOpen;

  const setSearchDropdownOpen = React.useCallback(
    (open: boolean) => {
      if (controlledSearchDropdownOpen === undefined) {
        setInternalSearchDropdownOpen(open);
      }
      onSearchDropdownOpenChange?.(open);
    },
    [controlledSearchDropdownOpen, onSearchDropdownOpenChange],
  );

  const setSearchScope = React.useCallback(
    (scope: HallSearchScope) => {
      setSearchScopeState(scope);
      onSearchScopeChange?.(scope);
    },
    [onSearchScopeChange],
  );

  const tableQuery = controlledTableQuery ?? internalTableQuery;
  const subjectFilter = controlledSubjectFilter ?? internalSubjectFilter;
  const friendQuery = controlledFriendQuery ?? internalFriendQuery;
  const activePanel = controlledActivePanel !== undefined ? controlledActivePanel : internalPanel;
  const studyPlanItems = controlledStudyPlanItems ?? internalPlanItems;

  const hallSearchId = React.useId();
  const searchResultsId = React.useId();
  const internalSearchInputRef = React.useRef<HTMLInputElement | null>(null);
  const hallSearchInputRef = externalSearchInputRef ?? internalSearchInputRef;
  const searchAreaRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<PanelTrigger | null>(null);
  const previewButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const viewButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const stageFallbackRef = React.useRef<HTMLDivElement | null>(null);
  const listHeadingRef = React.useRef<HTMLHeadingElement | null>(null);

  const setTableQuery = React.useCallback(
    (next: string) => {
      if (controlledTableQuery === undefined) {
        setInternalTableQuery(next);
      }
      onTableQueryChange?.(next);
    },
    [controlledTableQuery, onTableQueryChange],
  );

  const setSubjectFilter = React.useCallback(
    (next: string) => {
      if (controlledSubjectFilter === undefined) {
        setInternalSubjectFilter(next);
      }
      onSubjectFilterChange?.(next);
    },
    [controlledSubjectFilter, onSubjectFilterChange],
  );

  const setFriendQuery = React.useCallback(
    (next: string) => {
      if (controlledFriendQuery === undefined) {
        setInternalFriendQuery(next);
      }
      onFriendQueryChange?.(next);
    },
    [controlledFriendQuery, onFriendQueryChange],
  );

  const openPanel = React.useCallback(
    (panel: HallPanel, trigger?: PanelTrigger | null) => {
      if (trigger) {
        triggerRef.current = trigger;
      } else if (document.activeElement instanceof HTMLElement) {
        triggerRef.current = document.activeElement;
      }
      setSearchDropdownOpen(false);
      if (controlledActivePanel === undefined) {
        setInternalPanel(panel);
      }
      onActivePanelChange?.(panel);
      onPanelChange(true);
    },
    [controlledActivePanel, onActivePanelChange, onPanelChange],
  );

  const closePanel = React.useCallback(() => {
    if (controlledActivePanel === undefined) {
      setInternalPanel(null);
    }
    onActivePanelChange?.(null);
    onPanelChange(false);
  }, [controlledActivePanel, onActivePanelChange, onPanelChange]);

  const handlePreviewRequest = React.useCallback(
    (roomId: string, trigger?: PanelTrigger | null) => {
      onSelect(roomId);
      onPreview(roomId);
      openPanel('preview', trigger);
    },
    [onPreview, onSelect, openPanel],
  );

  const dedupedTables = React.useMemo(() => dedupeTables(tables), [tables]);
  const tablesById = React.useMemo(
    () => new Map(dedupedTables.map((t) => [t.roomId, t])),
    [dedupedTables],
  );
  const filteredTables = React.useMemo(
    () =>
      dedupedTables.some((t) => t.matches !== undefined)
        ? dedupedTables.filter((t) => t.matches !== false)
        : filterTables(dedupedTables, tableQuery, subjectFilter),
    [dedupedTables, subjectFilter, tableQuery],
  );
  const filteredFriends = React.useMemo(
    () => filterFriends(friends, friendQuery, tablesById),
    [friendQuery, friends, tablesById],
  );

  const subjects = React.useMemo(() => {
    const base = ['All'];
    const seen = new Set(['all']);
    for (const table of dedupedTables) {
      if (table.subject && !seen.has(table.subject.toLowerCase())) {
        seen.add(table.subject.toLowerCase());
        base.push(table.subject);
      }
    }
    return base;
  }, [dedupedTables]);

  const selectedTable = React.useMemo(() => {
    if (!selectedRoomId) return null;
    return tablesById.get(selectedRoomId) ?? null;
  }, [selectedRoomId, tablesById]);

  const selectedFriend = React.useMemo(() => {
    if (!selectedFriendId) return null;
    return friends.find((f) => f.userId === selectedFriendId) ?? null;
  }, [friends, selectedFriendId]);

  const selectedFriendPermittedTable = React.useMemo(() => {
    if (!selectedFriend) return null;
    return getPermittedFriendTable(selectedFriend, tablesById);
  }, [selectedFriend, tablesById]);

  const selectedFriendSceneTable = React.useMemo(() => {
    if (!selectedFriendPermittedTable) return null;
    return tablesById.get(selectedFriendPermittedTable.roomId) ?? null;
  }, [selectedFriendPermittedTable, tablesById]);

  const previewModel = React.useMemo(
    () => resolvePreviewModel(preview, actionState, currentSession),
    [actionState, currentSession, preview],
  );

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (activePanel !== null) return;
      if (view !== 'hall') return;

      if (e.key === 'Escape' && searchDropdownOpen) {
        e.preventDefault();
        hallSearchInputRef.current?.focus();
        setSearchDropdownOpen(false);
        return;
      }

      if (keyboard === 'stage') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableElement(e.target)) return;

      if (e.key === '/') {
        e.preventDefault();
        hallSearchInputRef.current?.focus();
        setSearchDropdownOpen(true);
        return;
      }

      if (e.code === 'KeyE' || e.key === 'e' || e.key === 'E') {
        if (selectedRoomId) {
          e.preventDefault();
          handlePreviewRequest(selectedRoomId);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activePanel,
    handlePreviewRequest,
    hallSearchInputRef,
    keyboard,
    searchDropdownOpen,
    selectedRoomId,
    setSearchDropdownOpen,
    view,
  ]);

  React.useEffect(() => {
    if (!searchDropdownOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Element;
      // A filter's option list is portalled outside the search area.
      if (target.closest?.('[data-radix-popper-content-wrapper]')) return;
      if (searchAreaRef.current && !searchAreaRef.current.contains(target)) {
        setSearchDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [searchDropdownOpen]);

  const handleCloseAutoFocus = React.useCallback(
    (event: Event) => {
      event.preventDefault();
      const originalTrigger = triggerRef.current;
      triggerRef.current = null;
      const trigger =
        originalTrigger === 'preview' ? previewButtonRef.current :
        originalTrigger === 'view' ? viewButtonRef.current :
        originalTrigger;
      if (
        trigger &&
        trigger.isConnected &&
        !trigger.hasAttribute('disabled') &&
        !trigger.closest('[hidden]')
      ) {
        trigger.focus();
      } else if (view === 'list') {
        listHeadingRef.current?.focus();
      } else if (!originalTrigger && keyboard === 'stage') {
        // Opened by a tap or E: nothing called openPanel, so the stage gets the focus back.
        const stage = stageFallbackRef.current;
        (stage?.querySelector<HTMLElement>('[role="application"]') ?? stage)?.focus();
      } else if (hallSearchInputRef.current && hallSearchInputRef.current.isConnected) {
        hallSearchInputRef.current.focus();
      } else {
        stageFallbackRef.current?.focus();
      }
      setSearchDropdownOpen(false);
    },
    [keyboard, view],
  );

  const handleTogglePlanItem = React.useCallback(
    (id: string) => {
      if (onToggleStudyPlanItem) {
        onToggleStudyPlanItem(id);
        return;
      }
      setInternalPlanItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, done: !item.done } : item)),
      );
    },
    [onToggleStudyPlanItem],
  );

  const handleAddPlanItem = React.useCallback(
    (text: string) => {
      if (onAddStudyPlanItem) {
        onAddStudyPlanItem(text);
        return;
      }
      setInternalPlanItems((prev) => [
        ...prev,
        { id: `plan-${prev.length + 1}`, text, done: false },
      ]);
    },
    [onAddStudyPlanItem],
  );

  const handleClearTableFilters = React.useCallback(() => {
    setTableQuery('');
    setSubjectFilter('All');
    onClearFilters?.();
  }, [onClearFilters, setSubjectFilter, setTableQuery]);

  const activeSearchValue = searchScope === 'tables' ? tableQuery : friendQuery;
  const handleSearchInputChange = (next: string) => {
    setSearchDropdownOpen(true);
    if (searchScope === 'tables') {
      setTableQuery(next);
    } else {
      setFriendQuery(next);
    }
  };

  const setMergedStageRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      stageFallbackRef.current = node;
      if (typeof stageRef === 'function') {
        stageRef(node);
      } else if (stageRef && 'current' in stageRef) {
        (stageRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
      }
    },
    [stageRef],
  );

  const tagPeopleLine = formatTagPeople(selectedTableSeats);
  const previewLocked = preview.status === 'ready'
    ? !preview.data.previewEnabled
    : preview.status === 'unavailable' && preview.retryable === false;
  const tagOverflow = previewLocked && preview.roomId === selectedRoomId ? 0 : overflowSeats(selectedTableSeats);
  const previewOverflow = preview.status === 'ready' && !previewLocked
    ? overflowSeats(dedupedTables.find((table) => table.roomId === preview.roomId)?.seats)
    : 0;

  const hideBottomForSoftKeyboard = !isDesktop && searchInputFocused;

  const quietCard =
    roomsStatus === 'ready' && dedupedTables.length === 0 ? (
      <div className="pointer-events-auto rounded-2xl border border-line bg-surface-1 p-4 text-sm space-y-2">
        <p className="font-bold text-fg">The hall is quiet right now.</p>
        <Button
          type="button"
          variant="secondary"
          onClick={() => (onCreateRoom ? onCreateRoom() : onNavigate('rooms'))}
        >
          Create a room
        </Button>
      </div>
    ) : null;
  const hallCard = rejoinSlot ?? quietCard;

  return (
    <div
      ref={rootRef}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      data-view={view}
      className="relative h-full w-full bg-surface text-fg"
    >
      {view === 'list' ? (
        <HallListView
          tables={dedupedTables}
          filteredTables={filteredTables}
          selectedRoomId={selectedRoomId}
          tableQuery={tableQuery}
          subjectFilter={subjectFilter}
          subjects={subjects}
          tableDiscovery={tableDiscovery}
          onTableQueryChange={setTableQuery}
          onSubjectFilterChange={setSubjectFilter}
          onClearFilters={handleClearTableFilters}
          onSwitchToHall={canSwitchToHall ? () => onViewChange('hall') : undefined}
          onQuickStudy={onQuickStudy}
          onOpenFriends={(trigger) => openPanel('friends', trigger)}
          onPreviewTable={(roomId, trigger) => handlePreviewRequest(roomId, trigger)}
          onRetryTables={onRetryTables}
          headingRef={listHeadingRef}
        />
      ) : (
        <div
          ref={setMergedStageRef}
          tabIndex={-1}
          role="region"
          aria-label="Reading hall"
          className="relative h-full w-full overflow-hidden outline-none"
        >
          <div className="absolute inset-0">{sceneSlot}</div>

          {sceneStatusOverlay}

          {/* Table name chips on desktop (>= 1024px) */}
          {isDesktop &&
            activePanel === null &&
            chipTables?.slice(0, 4).map((table) => (
              <button
                key={table.roomId}
                ref={(el) => setChipRef?.(table.roomId, el)}
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                onClick={() => handlePreviewRequest(table.roomId)}
                className="pointer-events-auto absolute top-0 left-0 z-10 min-h-11 max-w-44 truncate rounded-full border border-line bg-surface-1 px-3 py-1 text-sm font-bold text-fg enabled:hover:bg-surface-2"
              >
                {table.title}
              </button>
            ))}

          {/* Selected table tag over scene */}
          {selectedTable && activePanel === null && !hideBottomForSoftKeyboard && (() => {
            const x = clampAnchorPct(selectedTable.anchor?.xPct ?? 20, 12, 82);
            const y = clampAnchorPct(selectedTable.anchor?.yPct ?? 40, 22, 70);
            const phoneEdgeClass =
              x < 35
                ? 'left-4'
                : x > 65
                  ? 'right-4'
                  : 'left-1/2 -translate-x-1/2';
            const tagStyle: React.CSSProperties = tagRef
              ? { top: 0, left: 0 }
              : isDesktop
                ? { left: `${x}%`, top: `${y}%` }
                : { top: `${clampAnchorPct(y, 42, 62)}%` };

            return (
              <div
                ref={tagRef}
                data-hall-tag="true"
                style={tagStyle}
                // A tap anywhere on the tag opens it; on phones it has no button of its own.
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button')) return;
                  handlePreviewRequest(selectedTable.roomId, 'preview');
                }}
                className={cn(
                  'group pointer-events-auto cursor-pointer absolute z-10 max-w-xs rounded-2xl border border-line bg-surface-1 p-3 text-fg data-[compact=true]:flex data-[compact=true]:items-center data-[compact=true]:gap-3 data-[compact=true]:py-2',
                  tagRef
                    ? ''
                    : isDesktop
                      ? '-translate-x-1/2 -translate-y-1/2'
                      : cn('-translate-y-1/2', phoneEdgeClass),
                )}
              >
                <p
                  className="font-display text-base font-bold text-fg break-words group-data-[compact=true]:max-w-44 group-data-[compact=true]:truncate"
                  title={selectedTable.title}
                >
                  {selectedTable.title}
                </p>
                <p className="mt-1 text-sm text-fg-muted tabular-nums group-data-[compact=true]:hidden">
                  {formatOccupancy(selectedTable.onlineCount, selectedTable.maxCapacity)}
                </p>
                <SeatOverflow count={tagOverflow} />
                {tagPeopleLine && (
                  <p className="mt-1 text-sm text-fg-muted break-words group-data-[compact=true]:hidden">
                    {tagPeopleLine}
                  </p>
                )}
                {selectedFriend &&
                  selectedFriendPermittedTable &&
                  selectedFriendPermittedTable.roomId === selectedTable.roomId && (
                    <p
                      data-testid="hall-selected-friend-tag"
                      className="mt-1 text-sm font-bold text-accent group-data-[compact=true]:hidden"
                    >
                      {selectedFriend.displayName}
                    </p>
                  )}
                {isDesktop && (
                  <div className="mt-2 group-data-[compact=true]:mt-0">
                    <Button
                      ref={previewButtonRef}
                      type="button"
                      variant="soft"
                      className="w-full"
                      onClick={() => handlePreviewRequest(selectedTable.roomId, 'preview')}
                    >
                      Preview
                    </Button>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Permitted friend scene tag when friend is at another table */}
          {selectedFriend &&
            selectedFriendPermittedTable &&
            activePanel === null &&
            !hideBottomForSoftKeyboard &&
            selectedFriendPermittedTable.roomId !== selectedTable?.roomId && (
              <div
                data-testid="hall-selected-friend-tag"
                style={{
                  left: `${clampAnchorPct(selectedFriendSceneTable?.anchor?.xPct ?? 50, 12, 82)}%`,
                  top: `${clampAnchorPct(selectedFriendSceneTable?.anchor?.yPct ?? 45, 22, 70)}%`,
                }}
                className="pointer-events-auto absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-line bg-surface-1 px-3 py-1 text-sm font-bold text-accent"
              >
                {selectedFriend.displayName}
              </div>
            )}

          {/* Top HUD */}
          <div
            data-hall-top-hud="true"
            style={{
              paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
              paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
              paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
            }}
            className={cn(
              'pointer-events-none absolute inset-x-0 top-0 z-20 md:p-6 flex flex-col gap-2 @container',
              // Not while the search list is open: it hangs below this box and must not be clipped.
              !isDesktop && !searchDropdownOpen && 'max-h-[calc(100%_-_7rem)] overflow-y-auto',
            )}
          >
            {isDesktop ? (
              <div className="grid grid-cols-[1fr_minmax(320px,440px)_1fr] items-start gap-4">
                <button
                  type="button"
                  onClick={(e) => openPanel('nav', e.currentTarget)}
                  className="pointer-events-auto justify-self-start inline-flex min-h-12 items-center gap-2 rounded-2xl border border-line bg-surface-1 px-3 py-2 text-base font-bold text-fg enabled:hover:bg-surface-2"
                >
                  <span
                    data-gradient="mark"
                    aria-hidden="true"
                    className="flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent text-primary-ink"
                  >
                    <BookOpen className="size-4" />
                  </span>
                  <span>Nexus</span>
                </button>

                <div className="flex w-full flex-col items-center gap-2">
                  <div ref={searchAreaRef} className="pointer-events-auto relative w-full">
                    <form
                      role="search"
                      onSubmit={(e) => {
                        e.preventDefault();
                        setSearchDropdownOpen(true);
                      }}
                    >
                      <Label htmlFor={hallSearchId} className="sr-only">
                        Find a table or friend
                      </Label>
                      <div className="relative">
                        <Search
                          className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-fg-muted"
                          aria-hidden="true"
                        />
                        <Input
                          ref={hallSearchInputRef}
                          id={hallSearchId}
                          type="search"
                          aria-expanded={searchDropdownOpen}
                          aria-controls={searchDropdownOpen ? searchResultsId : undefined}
                          value={activeSearchValue}
                          onFocus={() => {
                            setSearchInputFocused(true);
                            setSearchDropdownOpen(true);
                          }}
                          onBlur={() => setSearchInputFocused(false)}
                          onClick={() => setSearchDropdownOpen(true)}
                          onChange={(e) => handleSearchInputChange(e.target.value)}
                          placeholder="Find a table or friend"
                          className="pl-12 pr-12"
                        />
                        <kbd
                          aria-hidden="true"
                          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded-lg border border-line bg-surface-1 px-2 py-1 text-sm text-fg-muted"
                        >
                          /
                        </kbd>
                      </div>
                    </form>

                    {searchDropdownOpen && (
                      <HallSearchDropdown
                        id={searchResultsId}
                        searchScope={searchScope}
                        onScopeChange={setSearchScope}
                        tableQuery={tableQuery}
                        friendQuery={friendQuery}
                        onClearSearch={() => handleSearchInputChange('')}
                        onClearFilters={handleClearTableFilters}
                        filteredTables={filteredTables}
                        filteredFriends={filteredFriends}
                        tableDiscovery={tableDiscovery}
                        friendDiscovery={friendDiscovery}
                        filtersSlot={filtersSlot}
                        trendingSlot={trendingSlot}
                        pagerSlot={pagerSlot}
                        hasFilters={hasFilters}
                        online={online}
                        friendsStatus={friendsStatus}
                        useTabRoles={keyboard === 'stage'}
                        onRetryTables={onRetryTables}
                        onRetryFriends={onRetryFriends}
                        onFindStudyBuddies={onFindStudyBuddies}
                        onSelectTable={(roomId) => {
                          setSearchDropdownOpen(false);
                          handlePreviewRequest(roomId);
                        }}
                        onSelectFriend={(userId, permittedRoomId) => {
                          setSearchDropdownOpen(false);
                          if (permittedRoomId) {
                            handlePreviewRequest(permittedRoomId);
                          } else {
                            onOpenFriendProfile(userId);
                          }
                        }}
                      />
                    )}
                  </div>

                  <div className="pointer-events-auto flex items-center gap-2">
                    {quickStudySlot ?? (
                      <Button type="button" variant="secondary" onClick={onQuickStudy}>
                        Quick study
                      </Button>
                    )}
                    {studyPlanSlot ? (
                      <div onClick={(e) => {
                        const target = e.target as HTMLElement;
                        // The plan's own sheet is a portal: its clicks bubble here through React.
                        if (!e.currentTarget.contains(target) || target.closest('button')) return;
                        openPanel('plan', e.currentTarget);
                      }}>
                        {studyPlanSlot}
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={(e) => openPanel('plan', e.currentTarget)}
                      >
                        My study plan
                      </Button>
                    )}
                  </div>
                </div>

                <div className="pointer-events-auto justify-self-end flex items-center gap-2">
                  {notificationsSlot}
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={(e) => openPanel('friends', e.currentTarget)}
                  >
                    <Users className="size-4" aria-hidden="true" />
                    <span>Friends</span>
                  </Button>
                  {prefsStatus !== 'missing' && (
                    <button
                      type="button"
                      aria-label="Your avatar"
                      onClick={(e) => openPanel('avatar', e.currentTarget)}
                      className="inline-flex size-12 items-center justify-center rounded-full border-2 border-primary bg-surface-2 text-base font-bold text-fg enabled:hover:bg-surface-2-hover"
                    >
                      {/* Drawn by CSS: initials are not the name of the button. */}
                      <span aria-hidden="true" data-initials={getAvatarInitials(selfLabel)} className="before:content-[attr(data-initials)]" />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={(e) => openPanel('nav', e.currentTarget)}
                    className="pointer-events-auto inline-flex min-h-12 items-center gap-2 rounded-2xl border border-line bg-surface-1 px-3 py-2 text-base font-bold text-fg enabled:hover:bg-surface-2"
                  >
                    <span
                      data-gradient="mark"
                      aria-hidden="true"
                      className="flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent text-primary-ink"
                    >
                      <BookOpen className="size-4" />
                    </span>
                    <span className="@max-[18rem]:sr-only">Nexus</span>
                  </button>

                  <div className="pointer-events-auto ml-auto flex flex-wrap items-center justify-end gap-2 @max-[18rem]:contents">
                    <div className="pointer-events-auto">{notificationsSlot}</div>
                    <Button
                      type="button"
                      variant="secondary"
                      aria-label="Friends"
                      className="pointer-events-auto"
                      onClick={(e) => openPanel('friends', e.currentTarget)}
                    >
                      <Users className="size-4" aria-hidden="true" />
                      <span className="max-[420px]:sr-only">Friends</span>
                    </Button>
                    {prefsStatus !== 'missing' && (
                      <button
                        type="button"
                        aria-label="Your avatar"
                        onClick={(e) => openPanel('avatar', e.currentTarget)}
                        className="pointer-events-auto inline-flex size-12 items-center justify-center rounded-full border-2 border-primary bg-surface-2 text-sm font-bold text-fg enabled:hover:bg-surface-2-hover"
                      >
                        {/* Drawn by CSS: initials are not the name of the button. */}
                      <span aria-hidden="true" data-initials={getAvatarInitials(selfLabel)} className="before:content-[attr(data-initials)]" />
                      </button>
                    )}
                  </div>
                </div>

                <div ref={searchAreaRef} className="pointer-events-auto relative w-full">
                  <form
                    role="search"
                    onSubmit={(e) => {
                      e.preventDefault();
                      setSearchDropdownOpen(true);
                    }}
                  >
                    <Label htmlFor={hallSearchId} className="sr-only">
                      Find a table or friend
                    </Label>
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-fg-muted"
                        aria-hidden="true"
                      />
                      <Input
                        ref={hallSearchInputRef}
                        id={hallSearchId}
                        type="search"
                        aria-expanded={searchDropdownOpen}
                        aria-controls={searchDropdownOpen ? searchResultsId : undefined}
                        value={activeSearchValue}
                        onFocus={() => {
                          setSearchInputFocused(true);
                          setSearchDropdownOpen(true);
                        }}
                        onBlur={() => setSearchInputFocused(false)}
                        onClick={() => setSearchDropdownOpen(true)}
                        onChange={(e) => handleSearchInputChange(e.target.value)}
                        placeholder="Find a table or friend"
                        className="pl-12"
                      />
                    </div>
                  </form>

                  {searchDropdownOpen && (
                    <HallSearchDropdown
                      id={searchResultsId}
                      searchScope={searchScope}
                      onScopeChange={setSearchScope}
                      tableQuery={tableQuery}
                      friendQuery={friendQuery}
                      onClearSearch={() => handleSearchInputChange('')}
                      onClearFilters={handleClearTableFilters}
                      filteredTables={filteredTables}
                      filteredFriends={filteredFriends}
                      tableDiscovery={tableDiscovery}
                      friendDiscovery={friendDiscovery}
                      filtersSlot={filtersSlot}
                      trendingSlot={trendingSlot}
                      pagerSlot={pagerSlot}
                      hasFilters={hasFilters}
                      online={online}
                      friendsStatus={friendsStatus}
                      useTabRoles={keyboard === 'stage'}
                      onRetryTables={onRetryTables}
                      onRetryFriends={onRetryFriends}
                      onFindStudyBuddies={onFindStudyBuddies}
                      onSelectTable={(roomId) => {
                        setSearchDropdownOpen(false);
                        handlePreviewRequest(roomId);
                      }}
                      onSelectFriend={(userId, permittedRoomId) => {
                        setSearchDropdownOpen(false);
                        if (permittedRoomId) {
                          handlePreviewRequest(permittedRoomId);
                        } else {
                          onOpenFriendProfile(userId);
                        }
                      }}
                    />
                  )}
                </div>

                <div className="pointer-events-auto grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2">
                  {quickStudySlot ?? (
                    <Button type="button" variant="secondary" onClick={onQuickStudy}>
                      Quick study
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => onViewChange('list')}
                  >
                    <List className="size-4" aria-hidden="true" />
                    <span>List view</span>
                  </Button>
                </div>

                {!isShortHeight && hallCard && (
                  <div className="pointer-events-auto">{hallCard}</div>
                )}
              </div>
            )}
          </div>

          {/* Bottom HUD */}
          {isDesktop ? (
            <div data-hall-bottom-hud="true" className="pointer-events-none absolute inset-x-0 bottom-0 z-20 p-6 flex flex-wrap items-end justify-between gap-4 xl:grid xl:grid-cols-[minmax(22rem,1fr)_auto_minmax(min-content,1fr)] xl:items-end">
              {rejoinSlot ? (
                <div className="pointer-events-auto xl:justify-self-start min-w-[min(22rem,100%)] max-w-[22rem]">
                  {rejoinSlot}
                </div>
              ) : quietCard ? (
                <div className="xl:justify-self-start min-w-[min(22rem,100%)] max-w-[22rem]">{quietCard}</div>
              ) : (
                <div className="pointer-events-auto xl:justify-self-start min-w-[min(22rem,100%)] max-w-[22rem] rounded-2xl border border-line bg-surface-1 px-4 py-3 text-sm">
                  <div className="flex items-center gap-2 font-bold text-fg">
                    <MapPin className="size-4 text-fg-muted shrink-0" aria-hidden="true" />
                    <span>Reading Hall</span>
                  </div>
                  <p className="mt-1 text-fg-muted">
                    {sharedWalking
                      ? 'Others see an unnamed avatar when you walk.'
                      : 'Only you can see yourself walking.'}{' '}
                    {!hasWalked && (
                      <button
                        type="button"
                        onClick={() => onViewChange('list')}
                        className="inline-flex min-h-6 items-center font-bold text-primary underline enabled:hover:text-fg"
                      >
                        Use list instead
                      </button>
                    )}
                  </p>
                </div>
              )}

              <div className="pointer-events-auto xl:justify-self-center hidden md:flex flex-wrap justify-center items-center gap-3 rounded-2xl border border-line bg-surface-1 px-4 py-2 text-sm text-fg-muted">
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded-lg border border-line bg-surface-2 px-2 py-1 text-fg">W</kbd>
                  <kbd className="rounded-lg border border-line bg-surface-2 px-2 py-1 text-fg">A</kbd>
                  <kbd className="rounded-lg border border-line bg-surface-2 px-2 py-1 text-fg">S</kbd>
                  <kbd className="rounded-lg border border-line bg-surface-2 px-2 py-1 text-fg">D</kbd>
                  <span>Move</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded-lg border border-line bg-surface-2 px-2 py-1 text-fg">Click</kbd>
                  <span>Walk there</span>
                </span>
                <span className="hidden lg:inline-flex items-center gap-1">
                  <kbd className="rounded-lg border border-line bg-surface-2 px-2 py-1 text-fg">Shift</kbd>
                  <span>Faster</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded-lg border border-line bg-surface-2 px-2 py-1 text-fg">E</kbd>
                  <span>Preview</span>
                </span>
                <Button type="button" variant="ghost" onClick={onRecenter}>
                  Recenter
                </Button>
              </div>

              <div className="pointer-events-auto xl:justify-self-end">
                <Button type="button" variant="secondary" onClick={() => onViewChange('list')}>
                  <List className="size-4" aria-hidden="true" />
                  <span>List view</span>
                </Button>
              </div>
            </div>
          ) : (
            activePanel === null && !hideBottomForSoftKeyboard && (
              <div
                data-hall-bottom-hud="true"
                style={{
                  paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
                  paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
                  paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
                }}
                className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-wrap items-end justify-between gap-2 sm:gap-4 @container"
              >
                <div className="pointer-events-auto min-w-0 shrink">
                  <Button
                    ref={viewButtonRef}
                    type="button"
                    variant="secondary"
                    className="px-3 sm:px-4"
                    onClick={() => openPanel('view', 'view')}
                  >
                    <Compass className="size-4" aria-hidden="true" />
                    <span className="@max-[18rem]:sr-only">View</span>
                  </Button>
                </div>

                <div className="pointer-events-auto shrink-0">
                  {movementSlot ?? (
                    <div
                      aria-hidden="true"
                      className="flex size-[64px] sm:size-[80px] items-center justify-center rounded-full border-2 border-line bg-surface-1"
                    >
                      <span className="block size-[32px] sm:size-[40px] rounded-full bg-primary" />
                    </div>
                  )}
                </div>

                <div className="pointer-events-auto min-w-0 shrink">
                  <Button
                    ref={previewButtonRef}
                    type="button"
                    variant="soft"
                    className="px-3 sm:px-4"
                    disabled={!selectedRoomId}
                    onClick={() => {
                      if (selectedRoomId) {
                        handlePreviewRequest(selectedRoomId, 'preview');
                      }
                    }}
                  >
                    <Eye className="hidden size-4 @max-[18rem]:block" aria-hidden="true" />
                    <span className="@max-[18rem]:sr-only">Preview</span>
                  </Button>
                </div>
              </div>
            )
          )}
        </div>
      )}

      <HallPanels
        activePanel={activePanel}
        isDesktop={isDesktop}
        preview={preview}
        previewModel={previewModel}
        previewOverflow={previewOverflow}
        actionState={actionState}
        entryControls={entryControls}
        currentSession={currentSession}
        friendQuery={friendQuery}
        filteredFriends={filteredFriends}
        friendDiscovery={friendDiscovery}
        myTableVisibility={myTableVisibility}
        myTableVisibilityPending={myTableVisibilityPending}
        myTableVisibilityError={myTableVisibilityError}
        onRetryMyTableVisibility={onRetryMyTableVisibility}
        selfLabel={selfLabel}
        reducedMotion={reducedMotion}
        studyPlanItems={studyPlanItems}
        onClose={closePanel}
        onOpenPanel={(panel) => openPanel(panel)}
        onCloseAutoFocus={handleCloseAutoFocus}
        onSit={onSit}
        onWatch={onWatch}
        onOtherTables={() => {
          closePanel();
          onOtherTables();
        }}
        onLeaveCurrentTable={onLeaveCurrentTable}
        onRetryPreview={onRetryPreview}
        onFriendQueryChange={setFriendQuery}
        onRetryFriends={onRetryFriends}
        onPreviewFriendTable={(roomId) => handlePreviewRequest(roomId)}
        onOpenFriendProfile={onOpenFriendProfile}
        onFindStudyBuddies={onFindStudyBuddies}
        onMyTableVisibilityChange={onMyTableVisibilityChange}
        onNavigate={onNavigate}
        onReducedMotionChange={onReducedMotionChange}
        onEditAvatar={onEditAvatar}
        onTurnCamera={onTurnCamera}
        onRecenter={onRecenter}
        onToggleStudyPlanItem={handleTogglePlanItem}
        onAddStudyPlanItem={handleAddPlanItem}
        studyPlanSlot={studyPlanSlot}
        rejoinSlot={isShortHeight ? (isDesktop ? rejoinSlot : hallCard) : undefined}
        navItems={navItems}
        onNavigateItem={onNavigateItem}
        sharedWalking={sharedWalking}
        online={online}
        friendsStatus={friendsStatus}
        prefsStatus={prefsStatus}
        entryNote={entryNote}
        onOpenRoomPage={onOpenRoomPage}
      />
    </div>
  );
};

interface HallSearchDropdownProps {
  id: string;
  searchScope: HallSearchScope;
  onScopeChange: (scope: HallSearchScope) => void;
  tableQuery: string;
  friendQuery: string;
  onClearSearch: () => void;
  onClearFilters: () => void;
  filteredTables: readonly ReturnType<typeof filterTables>[number][];
  filteredFriends: readonly ReturnType<typeof filterFriends>[number][];
  tableDiscovery: NonNullable<HallOverlayProps['tableDiscovery']>;
  friendDiscovery: NonNullable<HallOverlayProps['friendDiscovery']>;
  filtersSlot?: React.ReactNode;
  trendingSlot?: React.ReactNode;
  pagerSlot?: React.ReactNode;
  hasFilters?: boolean;
  online?: boolean;
  friendsStatus?: 'idle' | 'loading' | 'ready' | 'error' | 'missing';
  useTabRoles?: boolean;
  onRetryTables: () => void;
  onRetryFriends: () => void;
  onFindStudyBuddies: () => void;
  onSelectTable: (roomId: string) => void;
  onSelectFriend: (userId: string, permittedRoomId: string | null) => void;
}

const HallSearchDropdown: React.FC<HallSearchDropdownProps> = ({
  id,
  searchScope,
  onScopeChange,
  tableQuery,
  friendQuery,
  onClearSearch,
  onClearFilters,
  filteredTables,
  filteredFriends,
  tableDiscovery,
  friendDiscovery,
  filtersSlot,
  trendingSlot,
  pagerSlot,
  hasFilters = false,
  online = true,
  friendsStatus,
  useTabRoles = false,
  onRetryTables,
  onRetryFriends,
  onFindStudyBuddies,
  onSelectTable,
  onSelectFriend,
}) => {
  const discovery = searchScope === 'tables' ? tableDiscovery : friendDiscovery;
  const onRetry = searchScope === 'tables' ? onRetryTables : onRetryFriends;
  const hasQuery =
    searchScope === 'tables' ? tableQuery.trim() !== '' : friendQuery.trim() !== '';

  return (
    <div
      id={id}
      className="absolute inset-x-0 top-full z-30 mt-2 rounded-2xl border border-line bg-surface-1 p-3"
    >
      <div
        role={useTabRoles ? 'tablist' : 'group'}
        aria-label="Search scope"
        className="inline-flex w-full rounded-full bg-surface-2 p-1 gap-1"
      >
        <button
          type="button"
          role={useTabRoles ? 'tab' : undefined}
          aria-selected={useTabRoles ? searchScope === 'tables' : undefined}
          aria-pressed={!useTabRoles ? searchScope === 'tables' : undefined}
          onClick={() => onScopeChange('tables')}
          className={cn(
            'flex-1 min-h-11 rounded-full px-3 text-sm',
            searchScope === 'tables'
              ? 'bg-surface-3 font-bold text-fg'
              : 'font-normal text-fg-muted enabled:hover:text-fg',
          )}
        >
          Tables
        </button>
        <button
          type="button"
          role={useTabRoles ? 'tab' : undefined}
          aria-selected={useTabRoles ? searchScope === 'friends' : undefined}
          aria-pressed={!useTabRoles ? searchScope === 'friends' : undefined}
          onClick={() => onScopeChange('friends')}
          className={cn(
            'flex-1 min-h-11 rounded-full px-3 text-sm',
            searchScope === 'friends'
              ? 'bg-surface-3 font-bold text-fg'
              : 'font-normal text-fg-muted enabled:hover:text-fg',
          )}
        >
          Friends
        </button>
      </div>

      <div className="mt-3 max-h-64 overflow-y-auto">
        {searchScope === 'tables' && filtersSlot && <div className="mb-3">{filtersSlot}</div>}
        {searchScope === 'tables' && !hasQuery && trendingSlot && (
          <div className="mb-3">{trendingSlot}</div>
        )}
        {searchScope === 'friends' && friendsStatus === 'missing' ? (
          <div className="py-3 flex flex-col items-start gap-2">
            <p className="text-sm text-fg-muted">Friends’ tables aren’t available yet.</p>
            <Button type="button" variant="secondary" onClick={onFindStudyBuddies}>
              People
            </Button>
          </div>
        ) : searchScope === 'friends' && !online ? (
          <p role="status" className="py-3 text-center text-sm text-fg-muted">
            You’re offline.
          </p>
        ) : discovery.status === 'pending' ? (
          <p role="status" className="py-3 text-center text-sm text-fg-muted">
            {searchScope === 'tables' ? 'Loading tables…' : 'Loading friends…'}
          </p>
        ) : discovery.status === 'error' ? (
          <div role="alert" className="rounded-xl bg-danger-tint p-3 flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-danger">
              {discovery.errorMessage ||
                (searchScope === 'tables' ? "Couldn't load tables." : "Couldn't load friends.")}
            </span>
            <Button type="button" variant="secondary" onClick={onRetry}>
              Retry
            </Button>
          </div>
        ) : searchScope === 'tables' ? (
          filteredTables.length === 0 ? (
            <div className="py-3 flex flex-col items-center gap-2 text-center">
              <p className="text-sm text-fg-muted">
                {hasFilters ? 'No rooms match these filters.' : 'No matching tables.'}
              </p>
              {(hasQuery || hasFilters) && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={hasFilters ? onClearFilters : onClearSearch}
                >
                  {hasFilters ? 'Clear filters' : 'Clear search'}
                </Button>
              )}
            </div>
          ) : (
            <>
              <ul className="divide-y divide-line">
                {filteredTables.map((table) => (
                  <li key={table.roomId}>
                    <button
                      type="button"
                      onClick={() => onSelectTable(table.roomId)}
                      className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left enabled:hover:bg-surface-2"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-fg break-words">
                          {table.title}
                        </span>
                        {!table.anchor && (
                          <span className="block text-sm text-fg-muted">No place in the hall</span>
                        )}
                      </span>
                      <span className="text-sm text-fg-muted tabular-nums shrink-0">
                        {formatOccupancy(table.onlineCount, table.maxCapacity)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {pagerSlot && <div className="mt-3">{pagerSlot}</div>}
            </>
          )
        ) : filteredFriends.length === 0 ? (
          <div className="py-3 flex flex-col items-center gap-2 text-center">
            <p className="text-sm text-fg-muted">No matching friends.</p>
            {hasQuery && (
              <Button type="button" variant="secondary" onClick={onClearSearch}>
                Clear search
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {filteredFriends.map(({ friend, permittedTable }) => (
              <li key={friend.userId}>
                <button
                  type="button"
                  onClick={() => onSelectFriend(friend.userId, permittedTable?.roomId ?? null)}
                  className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left enabled:hover:bg-surface-2"
                >
                  <span className="text-sm font-bold text-fg break-words">
                    {friend.displayName}
                  </span>
                  <span className="text-xs text-fg-muted break-words">
                    {friendLocationLabel(permittedTable, friendsStatus === 'error')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
