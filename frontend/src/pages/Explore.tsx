import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, LoaderCircle } from 'lucide-react';
import type { LastSessionRoom } from '@nexus/contracts';
import { Page, PageHeader } from '../components/layout/Page';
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
  TrendingTopicsSection,
} from '../features/explore';
import { OnboardingCard } from '../features/onboarding';
import { saveOnboarding } from '../services/accountService';

import {
  knowledgeFeedQueryOptions,
  lastSessionQueryOptions,
  onboardingQueryOptions,
  roomsQueryOptions,
  trendingTopicsQueryOptions,
} from '../services/queries';
import { getTopics } from '../services/topicService';

interface ExploreProps {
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
  search: urlSearch,
  onSearchChange,
  onOpenRoom,
  onCreateRoom,
  onChooseTopics,
  rejoin,
}) => {
  const queryClient = useQueryClient();
  const [localSearch, setLocalSearch] = useState('');
  const search = urlSearch ?? localSearch;
  const changeSearch = (next: string, replace = false) =>
    onSearchChange ? onSearchChange(next, replace) : setLocalSearch(next);
  const filters = useMemo(() => parse(new URLSearchParams(search)), [search]);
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

  const roomsQuery = useQuery({
    ...roomsQueryOptions(queried),
    refetchInterval: 5_000,
    placeholderData: (previous) => previous,
  });
  const topicsQuery = useQuery({ ...trendingTopicsQueryOptions, refetchInterval: 10_000 });
  const feedQuery = useQuery({ ...knowledgeFeedQueryOptions, refetchInterval: 10_000 });
  const allTopicsQuery = useQuery({ queryKey: ['topics', 'all'], queryFn: getTopics });
  const onboardingQuery = useQuery({ ...onboardingQueryOptions, retry: false });
  const lastSessionQuery = useQuery({ ...lastSessionQueryOptions, enabled: Boolean(rejoin) });
  const [rejoinFailed, setRejoinFailed] = useState(false);
  const [isRejoining, setIsRejoining] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [isSkippingOnboarding, setIsSkippingOnboarding] = useState(false);

  const rooms = roomsQuery.data?.publicRooms ?? [];
  const page = filters.page ?? 1;

  // An empty page further on (the list shrank) goes back to the first one.
  const isStalePage =
    page > 1 && !typing && !roomsQuery.isPlaceholderData && roomsQuery.data?.publicRooms.length === 0;
  useEffect(() => {
    if (isStalePage) changeSearch(toSearch({ ...filters, page: undefined }), true);
  }, [isStalePage]);

  const isFirstLoad =
    (!roomsQuery.isFetched && !roomsQuery.isPlaceholderData) ||
    !topicsQuery.isFetched ||
    !feedQuery.isFetched ||
    !onboardingQuery.isFetched ||
    Boolean(rejoin && !lastSessionQuery.isFetched);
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
    changeSearch(toSearch(next));
  }

  function clearFilters(): void {
    changeSearch(toSearch(filters.sort ? { sort: filters.sort } : {}));
    showList();
  }

  async function handleSkipOnboarding(): Promise<void> {
    if (isSkippingOnboarding) return;
    setIsSkippingOnboarding(true);
    try {
      const res = await saveOnboarding({ skip: true });
      await queryClient.cancelQueries({ queryKey: ['me', 'onboarding'] });
      queryClient.setQueryData(['me', 'onboarding'], res);
      void queryClient.invalidateQueries({ queryKey: ['me'] });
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
    const entered = await rejoin.enter(room);
    setIsRejoining(false);
    if (!entered) {
      setRejoinFailed(true);
      void lastSessionQuery.refetch();
    }
  }

  if (isFirstLoad) {
    return (
      <Page>
        <div className="flex items-center justify-center py-24">
          <LoaderCircle className="animate-spin text-primary" size={24} />
        </div>
      </Page>
    );
  }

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

  return (
    <Page>
      <PageHeader
        title="Explore the Network"
        description="Discover active study nodes and trending knowledge clusters."
      />

      {hasError && (
        <div className="bg-danger-tint text-danger rounded-2xl p-4 flex items-center gap-3 mb-6">
          <AlertCircle size={20} className="shrink-0" />
          <p className="text-sm">Failed to load explore data.</p>
        </div>
      )}

      <div className="space-y-8 md:space-y-12">
        {showRejoin && (
          <RejoinCard
            room={lastSession}
            isJoining={isRejoining}
            errorMessage={rejoinFailed ? rejoin?.errorMessage : undefined}
            onRejoin={(room) => void handleRejoin(room)}
          />
        )}

        {showOnboardingCard && (
          <OnboardingCard
            isSkipping={isSkippingOnboarding}
            onChoose={() => onChooseTopics?.()}
            onSkip={() => void handleSkipOnboarding()}
          />
        )}

        <section>
          <div className="flex items-center gap-2 mb-4">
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
            search={new URLSearchParams(search).get('q') ?? ''}
            filters={filters}
            topics={allTopicsQuery.data?.topics ?? []}
            showSort={hasChosenTopics}
            onSearchChange={typeSearch}
            onFilterChange={(change) => setFilters({ ...filters, ...change, page: undefined })}
            onClear={hasFilters(filters) ? clearFilters : undefined}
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

        <TrendingTopicsSection
          query={q}
          topics={topics}
          filteredTopics={filteredTopics}
          onTopicPlay={(slug) => {
            setFilters({ ...filters, topic: slug, page: undefined });
            showList();
          }}
        />

        {!q && <KnowledgeFeedSection knowledgeFeed={feedQuery.data?.feed ?? []} />}
      </div>
    </Page>
  );
};

export default Explore;
