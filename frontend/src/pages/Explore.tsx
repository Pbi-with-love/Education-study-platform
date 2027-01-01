import type { HallCurrentSession } from '../features/hall-overlay';
import React, { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Box, LoaderCircle } from 'lucide-react';
import type { AuthUser, LastSessionRoom } from '@nexus/contracts';
import { Page } from '../components/layout/Page';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import {
  FilterBar,
  hasFilters,
  parse,
  toSearch,
  type RoomFilters,
  KnowledgeFeedSection,
  Pager,
  RejoinCard,
  RoomCard,
  StudyDeskHeader,
  TrendingTopicsSection,
  FilterSelects,
  QuickStudy,
  useQuickStudy,
} from '../features/explore';
import { NotificationBell } from '../features/notifications';
import { StudyPlanEntry } from '../features/study-plan';
import { OnboardingCard, persistOnboarding } from '../features/onboarding';

import {
  hallRoomsQueryOptions,
  knowledgeFeedQueryOptions,
  lastSessionQueryOptions,
  onboardingQueryOptions,
  roomsQueryOptions,
  topicsQueryOptions,
  trendingTopicsQueryOptions,
} from '../services/queries';
import { setPreference } from '../lib/preferences';

// The hall, with its overlay and scene, is downloaded only when somebody asks for it.
const loadHall = () => import('../features/hall-integration');
const HallView = lazy(() => loadHall().then((hall) => ({ default: hall.HallView })));

/** What the 3D view needs from the app around the page. Without it there is no 3D button. */
export interface ExploreHall {
  open: boolean;
  onOpenChange: (open: boolean, replace?: boolean) => void;
  nav: { id: string; label: string }[];
  onNavigate: (destination: string) => void;
  onOpenProfile: (userId: string) => void;
  /** Camera and microphone off. */
  enter: (
    roomId: string,
    slug: string,
    watching: boolean,
    beforeShow?: (seatId: string | undefined) => Promise<void> | undefined,
  ) => Promise<boolean>;
  errorMessage: string;
  entryErrorCode?: string;
  currentSession?: HallCurrentSession | null;
  onCancelEntry?: () => void;
  onLeaveCurrentTable?: () => Promise<void>;
}

interface ExploreProps {
  hall?: ExploreHall;
  currentUser?: AuthUser | null;
  /** The query string of the address. Without it the filters live in the page. */
  search?: string;
  onSearchChange?: (search: string, replace: boolean) => void;
  onOpenRoom?: (slug: string) => void;
  onCreateRoom?: () => void;
  onChooseTopics?: () => void;
  rejoin?: {
    inRoom: boolean;
    errorMessage: string;
    enter: (room: LastSessionRoom) => Promise<boolean>;
  };
}

const TYPING_DELAY_MS = 300;

const Explore: React.FC<ExploreProps> = ({
  currentUser = null,
  search: urlSearch,
  onSearchChange,
  onOpenRoom,
  onCreateRoom,
  onChooseTopics,
  rejoin,
  hall,
}) => {
  const queryClient = useQueryClient();
  const [localSearch, setLocalSearch] = useState('');
  const search = urlSearch ?? localSearch;
  const changeSearch = (next: string, replace = false) =>
    onSearchChange ? onSearchChange(next, replace) : setLocalSearch(next);
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const searchText = searchParams.get('q') ?? '';
  const filters = useMemo(() => parse(searchParams), [searchParams]);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  // Only a changed q waits, and only the request: the address and the controls are immediate.
  const [applied, setApplied] = useState(filters);
  const typing = filters.q !== applied.q;
  useEffect(() => {
    if (!typing) {
      setApplied(filters);
      return;
    }
    const timer = window.setTimeout(() => setApplied(filters), TYPING_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [filters, typing]);
  const queried = typing ? applied : filters;

  const inHall = Boolean(hall?.open);
  const timer = useQuickStudy();

  const roomsQuery = useQuery({
    ...roomsQueryOptions(queried),
    refetchInterval: inHall ? 30_000 : 5_000,
    placeholderData: (previous) => previous,
  });
  const hallRoomsQuery = useQuery({
    ...hallRoomsQueryOptions,
    enabled: inHall,
    refetchInterval: 30_000,
  });
  const polling = inHall ? false : 10_000;
  const topicsQuery = useQuery({ ...trendingTopicsQueryOptions, refetchInterval: polling });
  const feedQuery = useQuery({ ...knowledgeFeedQueryOptions, refetchInterval: polling });
  const allTopicsQuery = useQuery(topicsQueryOptions);
  const onboardingQuery = useQuery({ ...onboardingQueryOptions, retry: false });
  const lastSessionQuery = useQuery({ ...lastSessionQueryOptions, enabled: Boolean(rejoin) });
  const [rejoinFailed, setRejoinFailed] = useState(false);
  const [isRejoining, setIsRejoining] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [isSkippingOnboarding, setIsSkippingOnboarding] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  const rooms = roomsQuery.data?.publicRooms ?? [];
  const page = filters.page ?? 1;

  // An empty page further on (the list shrank) goes back to the first one.
  const isStalePage =
    page > 1 && !typing && !roomsQuery.isPlaceholderData && roomsQuery.data?.publicRooms.length === 0;
  useEffect(() => {
    if (isStalePage) changeSearch(toSearch({ ...filters, q: searchText, page: undefined }), true);
  }, [isStalePage]);

  const initialDataReady =
    (roomsQuery.isFetched || roomsQuery.isPlaceholderData) &&
    topicsQuery.isFetched &&
    feedQuery.isFetched &&
    onboardingQuery.isFetched &&
    (!rejoin || lastSessionQuery.isFetched);
  useEffect(() => {
    if (initialDataReady && !hasLoadedOnce) {
      setHasLoadedOnce(true);
    }
  }, [initialDataReady, hasLoadedOnce]);
  const isFirstLoad = !hasLoadedOnce && !initialDataReady;
  const hasError = [roomsQuery, topicsQuery, feedQuery].some(
    (query) => query.isFetched && query.data === undefined,
  );

  function showList(): void {
    const heading = headingRef.current;
    heading?.focus({ preventScroll: true });
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    heading?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }

  function setFilters(next: RoomFilters): void {
    changeSearch(toSearch({ ...next, q: searchText }));
  }

  function clearFilters(): void {
    changeSearch(toSearch(filters.sort ? { sort: filters.sort } : {}));
    showList();
  }

  async function handleSkipOnboarding(): Promise<void> {
    if (isSkippingOnboarding) return;
    setIsSkippingOnboarding(true);
    try {
      await persistOnboarding(queryClient, { skip: true });
    } catch {
      // Card still hides locally until next visit
    } finally {
      setOnboardingDismissed(true);
      setIsSkippingOnboarding(false);
    }
  }

  function typeSearch(value: string): void {
    const next = new URLSearchParams(search);
    if (value) next.set('q', value);
    else next.delete('q');
    next.delete('page');
    changeSearch(next.toString(), true);
  }

  async function handleRejoin(room: LastSessionRoom): Promise<void> {
    if (!rejoin) return;
    setRejoinFailed(false);
    setIsRejoining(true);
    const entered = inHall && hall
      ? await hall.enter(room.id, room.slug, false)
      : await rejoin.enter(room);
    setIsRejoining(false);
    if (!entered) {
      setRejoinFailed(true);
      void lastSessionQuery.refetch();
    }
  }

  // Inside the hall a filtered list is the matches; otherwise every placed room is one.
  const filtered = hasFilters(queried) || (queried.page ?? 1) > 1;
  const hallRooms = hallRoomsQuery.data;
  const listed = roomsQuery.data?.publicRooms;
  const results = useMemo(() => {
    if (filtered) return listed ?? [];
    const known = new Set((listed ?? []).map((room) => room.id));
    return [...(listed ?? []), ...(hallRooms ?? []).filter((room) => !known.has(room.id))];
  }, [filtered, listed, hallRooms]);
  const firstPage = useMemo(() => hallRooms ?? [], [hallRooms]);

  const [noWebgl, setNoWebgl] = useState(false);
  const previewedRef = useRef<string | null>(null);
  const scrollRef = useRef(0);
  const wasInHallRef = useRef(inHall);

  function openHall(): void {
    scrollRef.current = window.scrollY;
    setNoWebgl(false);
    if (currentUser) setPreference(`hallView.${currentUser.id}`, true);
    hall?.onOpenChange(true);
  }

  function showListView(): void {
    if (currentUser) setPreference(`hallView.${currentUser.id}`, false);
    hall?.onOpenChange(false);
  }

  // Back in the list, however it happened: the same place, on the room last looked at.
  useLayoutEffect(() => {
    const was = wasInHallRef.current;
    wasInHallRef.current = inHall;
    if (!was || inHall) return;
    window.scrollTo(0, scrollRef.current);
    const title = results.find((room) => room.id === previewedRef.current)?.title;
    const button = Array.from(document.querySelectorAll<HTMLButtonElement>('button[aria-label]')).find(
      (el) => el.getAttribute('aria-label') === `View room ${title}`,
    );
    (button ?? headingRef.current)?.focus({ preventScroll: true });
  }, [inHall]);

  const lastSession = lastSessionQuery.data?.room;
  const showRejoin =
    lastSession && !rejoin?.inRoom && (lastSession.join.allowed || lastSession.join.code === 'ROOM_FULL');
  const showOnboardingCard =
    !onboardingDismissed && onboardingQuery.data?.onboarding.done === false;
  const hasChosenTopics = (onboardingQuery.data?.onboarding.topics.length ?? 0) > 0;
  const topics = topicsQuery.data?.topics ?? [];
  const q = (filters.q ?? '').toLowerCase();
  const filteredTopics = q
    ? topics.filter(
        (t) => t.name.toLowerCase().includes(q) || (t.category || '').toLowerCase().includes(q),
      )
    : topics;
  const isBusy = typing || roomsQuery.isPlaceholderData;

  const spinner = (
    <Page>
      <div className="flex items-center justify-center py-24">
        <LoaderCircle className="animate-spin text-primary" size={24} />
      </div>
    </Page>
  );

  const quickStudy = <QuickStudy timer={timer} />;
  const allTopics = allTopicsQuery.data?.topics ?? [];
  const onFilterChange = (change: RoomFilters) =>
    setFilters({ ...filters, ...change, page: undefined });
  const rejoinCard = (compact: boolean) =>
    showRejoin ? (
      <RejoinCard
        room={lastSession}
        compact={compact}
        isJoining={isRejoining}
        errorMessage={rejoinFailed ? rejoin?.errorMessage : undefined}
        onRejoin={(room) => void handleRejoin(room)}
      />
    ) : null;

  const trending = (
    <TrendingTopicsSection
      query={q}
      topics={topics}
      filteredTopics={filteredTopics}
      onTopicPlay={(slug) => {
        setFilters({ ...filters, topic: slug, page: undefined });
        if (!inHall) showList();
      }}
    />
  );

  const list = isFirstLoad ? spinner : (
    <Page>
      <StudyDeskHeader currentUser={currentUser} />

      {noWebgl && (
        <p role="status" className="text-sm text-fg-muted mb-3">
          3D isn’t available on this device.
        </p>
      )}

      {hasError && (
        <div className="bg-danger-tint text-danger rounded-2xl p-4 flex items-center gap-3 mb-6">
          <AlertCircle size={20} className="shrink-0" />
          <p className="text-sm">Failed to load explore data.</p>
        </div>
      )}

      <div className="space-y-3 sm:space-y-8 md:space-y-12">
        {rejoinCard(false)}

        {showOnboardingCard && (
          <OnboardingCard
            isSkipping={isSkippingOnboarding}
            onChoose={() => onChooseTopics?.()}
            onSkip={() => void handleSkipOnboarding()}
          />
        )}

        <section>
          <div className="flex items-center gap-2 mb-2 sm:mb-4">
            <h3
              ref={headingRef}
              tabIndex={-1}
              className="text-xl font-display font-bold text-fg scroll-mt-20"
            >
              Study rooms
            </h3>
            <span className="size-4 shrink-0">
              {isBusy && (
                <LoaderCircle className="animate-spin text-primary" size={16} aria-label="Loading rooms" />
              )}
            </span>
          </div>
          {filters.q && (
            <p className="text-sm text-fg-muted mb-3 break-words">
              Showing results for <span className="font-bold text-fg">&quot;{filters.q}&quot;</span>
            </p>
          )}
          <FilterBar
            search={searchText}
            filters={filters}
            topics={allTopics}
            showSort={hasChosenTopics}
            onSearchChange={typeSearch}
            onFilterChange={onFilterChange}
            onClear={hasFilters(filters) ? clearFilters : undefined}
            quickStudy={quickStudy}
            viewSwitch={
              hall && (
                <Button
                  type="button"
                  variant="secondary"
                  className="shrink-0 sm:order-last sm:ml-auto"
                  onClick={openHall}
                  onPointerEnter={() => void loadHall()}
                  onFocus={() => void loadHall()}
                >
                  <Box size={20} aria-hidden="true" />
                  3D hall
                </Button>
              )
            }
          />

          <div aria-busy={isBusy}>
            {rooms.length > 0 ? (
              <Card className="p-0 md:p-0 overflow-hidden">
                <div className="divide-y divide-line">
                  {rooms.map((room) => (
                    <RoomCard key={room.id} room={room} onView={(slug) => onOpenRoom?.(slug)} />
                  ))}
                </div>
              </Card>
            ) : roomsQuery.data ? (
              <Card className="py-8 flex flex-col items-center gap-4 text-center">
                <p className="text-sm text-fg-muted">
                  {hasFilters(filters)
                    ? 'No rooms match these filters.'
                    : 'No public rooms right now.'}
                </p>
                <Button
                  type="button"
                  variant="soft"
                  onClick={hasFilters(filters) ? clearFilters : onCreateRoom}
                >
                  {hasFilters(filters) ? 'Clear filters' : 'Create a room'}
                </Button>
              </Card>
            ) : null}
          </div>

          <Pager
            page={page}
            hasNext={Boolean(roomsQuery.data?.hasMore) && !isBusy}
            onPageChange={(next) => {
              setFilters({ ...filters, page: next === 1 ? undefined : next });
              showList();
            }}
          />
        </section>

        {trending}

        {!q && <KnowledgeFeedSection knowledgeFeed={feedQuery.data?.feed ?? []} />}
      </div>
    </Page>
  );

  return (
    <div className={inHall ? 'h-full' : undefined}>
      <div hidden={inHall}>{list}</div>
      {hall && inHall && (
        <Suspense fallback={spinner}>
          <HallView
            userId={currentUser?.id ?? ''}
            selfName={currentUser?.displayName ?? ''}
            results={results}
            firstPage={firstPage}
            roomsStatus={
              hallRoomsQuery.data ? 'ready' : hallRoomsQuery.isError ? 'error' : 'loading'
            }
            onRefreshRooms={() => void queryClient.invalidateQueries({ queryKey: ['rooms'] })}
            tableSearch={searchText}
            onTableSearch={typeSearch}
            onClearFilters={() =>
              changeSearch(toSearch(filters.sort ? { sort: filters.sort } : {}))
            }
            slots={{
              quickStudy,
              studyPlan: currentUser && (
                <StudyPlanEntry key={currentUser.id} currentUser={currentUser} />
              ),
              filters: (
                <div className="grid grid-cols-2 gap-2 [&>button]:w-full">
                  <FilterSelects
                    filters={filters}
                    topics={allTopics}
                    showSort={hasChosenTopics}
                    onFilterChange={onFilterChange}
                  />
                </div>
              ),
              trending,
              pager: (
                <Pager
                  page={page}
                  hasNext={Boolean(roomsQuery.data?.hasMore) && !isBusy}
                  onPageChange={(next) =>
                    setFilters({ ...filters, page: next === 1 ? undefined : next })
                  }
                />
              ),
              notifications: <NotificationBell />,
              rejoin: showRejoin ? rejoinCard(true) : null,
            }}
            nav={hall.nav}
            onNavigate={hall.onNavigate}
            onOpenProfile={hall.onOpenProfile}
            startRoomId={lastSessionQuery.data?.room?.id ?? null}
            entryNote={
              timer.status === 'running' || timer.status === 'paused'
                ? 'Your Quick study timer ends when you enter a table.'
                : null
            }
            onEnter={hall.enter}
            errorMessage={hall.errorMessage}
            entryErrorCode={hall.entryErrorCode}
            currentSession={hall.currentSession}
            onCancelEntry={hall.onCancelEntry}
            onLeaveCurrentTable={hall.onLeaveCurrentTable}
            onOpenRoomPage={(slug) => onOpenRoom?.(slug)}
            onPreviewed={(roomId) => {
              previewedRef.current = roomId;
            }}
            onListView={showListView}
            onUnsupported={() => {
              setNoWebgl(true);
              hall.onOpenChange(false, true);
            }}
          />
        </Suspense>
      )}
    </div>
  );
};

export default Explore;
