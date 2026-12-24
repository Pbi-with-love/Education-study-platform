import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import { LoaderCircle } from 'lucide-react';
import type { AuthUser } from '@nexus/contracts';
import { Page, PageHeader } from '../components/layout/Page';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { parse, toSearch } from '../features/explore/filters';
import { lastSessionQueryOptions, roomsQueryOptions, trendingTopicsQueryOptions } from '../services/queries';
import { getTopics } from '../services/topicService';
import type { ScreenId } from '../types/ui';

interface ExploreProps {
  setScreen?: (screen: ScreenId) => void;
  currentUser: AuthUser | null;
  searchQuery?: string;
  setSearchQuery?: (query: string) => void;
}

const Explore: React.FC<ExploreProps> = ({ setScreen, currentUser: _currentUser }) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => parse(searchParams), [searchParams]);
  const [searchText, setSearchText] = useState(filters.q ?? '');
  const listHeadingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    setSearchText(filters.q ?? '');
  }, [filters.q]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = parse(searchParams);
      if (searchText === (next.q ?? '')) return;
      const updated = { ...next, q: searchText || undefined, page: undefined };
      setSearchParams(toSearch(updated), { replace: true });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchText, searchParams, setSearchParams]);

  const roomsQuery = useQuery({
    ...roomsQueryOptions(filters),
    refetchInterval: 5_000,
  });
  const topicsQuery = useQuery({
    ...trendingTopicsQueryOptions,
  });
  const allTopicsQuery = useQuery({
    queryKey: ['topics', 'all'],
    queryFn: getTopics,
  });
  const lastSessionQuery = useQuery(lastSessionQueryOptions);

  const rooms = roomsQuery.data?.publicRooms ?? [];
  const topics = topicsQuery.data?.topics ?? [];
  const allTopics = allTopicsQuery.data?.topics ?? [];
  const lastSession = lastSessionQuery.data?.room ?? null;

  function updateFilter(key: 'topic' | 'level' | 'state', value: string) {
    const next = { ...filters, [key]: value || undefined, page: undefined };
    setSearchParams(toSearch(next), { replace: true });
  }

  function clearFilters() {
    setSearchParams('', { replace: true });
    window.requestAnimationFrame(() => listHeadingRef.current?.focus());
  }

  const hasFilters = Boolean(filters.q || filters.topic || filters.level || filters.state || (filters.page && filters.page !== 1));
  const page = filters.page ?? 1;

  return (
    <Page>
      <PageHeader title="Explore the Network" description="Discover active study rooms." />

      {lastSession && lastSession.join.allowed && (
        <Card className="mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm text-fg-muted">Continue where you left off</p>
            <h3 className="text-xl font-display font-bold text-fg">{lastSession.title}</h3>
            <p className="text-sm text-fg-muted">{lastSession.topic ?? 'General'} · {lastSession.participantCount} people online</p>
          </div>
          <Button
            type="button"
            variant="soft"
            disabled={!lastSession.join.allowed}
            onClick={() => {
              navigate(`/rooms/${encodeURIComponent(lastSession.slug)}`, { replace: true });
            }}
          >
            Rejoin
          </Button>
        </Card>
      )}

      <section ref={undefined} aria-busy={roomsQuery.isFetching}>
        <h2 ref={listHeadingRef} tabIndex={-1} className="text-xl font-display font-bold text-fg mb-4">
          Study rooms
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-6">
          <Input
            className="sm:col-span-1"
            aria-label="Search rooms"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value.slice(0, 100))}
          />
          <label className="sr-only" htmlFor="topic-filter">Topic</label>
          <select id="topic-filter" className="h-12 rounded-xl bg-surface-2 border border-control px-4 text-sm text-fg" value={filters.topic ?? 'all'} onChange={(event) => updateFilter('topic', event.target.value === 'all' ? '' : event.target.value)}>
            <option value="all">All topics</option>
            {allTopics.map((topic) => <option key={topic.slug} value={topic.slug}>{topic.name}</option>)}
            {filters.topic && !allTopics.some((topic) => topic.slug === filters.topic) && <option value={filters.topic}>{filters.topic}</option>}
          </select>
          <label className="sr-only" htmlFor="level-filter">Level</label>
          <select id="level-filter" className="h-12 rounded-xl bg-surface-2 border border-control px-4 text-sm text-fg" value={filters.level ?? 'all'} onChange={(event) => updateFilter('level', event.target.value === 'all' ? '' : event.target.value)}>
            <option value="all">All levels</option>
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
          </select>
          <label className="sr-only" htmlFor="state-filter">State</label>
          <select id="state-filter" className="h-12 rounded-xl bg-surface-2 border border-control px-4 text-sm text-fg" value={filters.state ?? 'all'} onChange={(event) => updateFilter('state', event.target.value === 'all' ? '' : event.target.value)}>
            <option value="all">Any state</option>
            <option value="open">Open</option>
            <option value="focusing">Focusing</option>
            <option value="break">On a break</option>
          </select>
        </div>

        {hasFilters && (
          <Button type="button" variant="ghost" onClick={clearFilters} className="mb-4">Clear filters</Button>
        )}

        {roomsQuery.isFetching && <LoaderCircle className="animate-spin mb-4" size={16} aria-label="Loading rooms" />}

        {rooms.length === 0 ? (
          <Card className="text-center py-8">
            <p className="text-sm text-fg-muted">{hasFilters ? 'No rooms match these filters.' : 'No public rooms right now.'}</p>
            <Button type="button" variant="soft" onClick={() => hasFilters ? clearFilters() : navigate('/rooms')} className="mt-4">
              {hasFilters ? 'Clear filters' : 'Create a room'}
            </Button>
          </Card>
        ) : (
          <Card className="divide-y divide-line">
            {rooms.map((room) => (
              <div key={room.id} className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-fg">{room.title}</h3>
                  <p className="text-sm text-fg-muted">{room.topic ?? 'General'} · {room.difficultyLevel} · {room.roomType}</p>
                  <p className="text-sm text-fg-muted">Hosted by {room.hostName} · {room.participantCount} of {room.maxCapacity} people online</p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge variant={room.state === 'focusing' ? 'primary' : room.state === 'break' ? 'accent' : 'neutral'}>
                    {room.state === 'focusing' ? 'Focusing' : room.state === 'break' ? 'On a break' : 'Open'}
                  </Badge>
                  <Button type="button" variant="soft" aria-label={`View room ${room.title}`} onClick={() => navigate(`/rooms/${encodeURIComponent(room.slug)}`)}>
                    View room
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        )}

        <div className="flex items-center justify-between mt-6">
          {page > 1 ? <Button type="button" variant="secondary" onClick={() => setSearchParams(toSearch({ ...filters, page: page - 1 }))}>Previous</Button> : <span />}
          {(page > 1 || roomsQuery.data?.hasMore) && <span className="text-sm text-fg-muted">Page {page}</span>}
          {roomsQuery.data?.hasMore && <Button type="button" variant="secondary" onClick={() => setSearchParams(toSearch({ ...filters, page: page + 1 }))}>Next</Button>}
        </div>
      </section>

      {topics.length > 0 && (
        <section className="mt-8">
          <h2 className="text-xl font-display font-bold text-fg mb-4">Trending topics</h2>
          <div className="flex flex-wrap gap-2">
            {topics.map((topic) => (
              <Button key={topic.slug} type="button" variant="secondary" onClick={() => updateFilter('topic', topic.slug)}>{topic.name}</Button>
            ))}
          </div>
        </section>
      )}
    </Page>
  );
};

export default Explore;
