import React, { useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, LoaderCircle, Search, X } from 'lucide-react';
import {
  knowledgeFeedQueryOptions,
  roomLobbyQueryOptions,
  trendingTopicsQueryOptions,
} from '../services/queries';
import { Page, PageHeader } from '../components/layout/Page';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import TrendingTopicsSection from '../features/explore/TrendingTopicsSection';
import ActiveRoomsSection from '../features/explore/ActiveRoomsSection';
import KnowledgeFeedSection from '../features/explore/KnowledgeFeedSection';
import type { AuthUser } from '@nexus/contracts';
import type { ScreenId } from '../types/ui';

interface ExploreProps {
  setScreen?: (screen: ScreenId) => void;
  currentUser: AuthUser | null;
  searchQuery?: string;
  setSearchQuery?: (query: string) => void;
}

const Explore: React.FC<ExploreProps> = ({
  setScreen,
  currentUser: _currentUser,
  searchQuery = '',
  setSearchQuery,
}) => {
  const roomsSectionRef = useRef<HTMLElement | null>(null);

  const roomsQuery = useQuery({
    ...roomLobbyQueryOptions,
    refetchInterval: 10_000,
  });
  const topicsQuery = useQuery({
    ...trendingTopicsQueryOptions,
    refetchInterval: 10_000,
  });
  const feedQuery = useQuery({
    ...knowledgeFeedQueryOptions,
    refetchInterval: 10_000,
  });

  const rooms = roomsQuery.data?.publicRooms ?? [];
  const topics = topicsQuery.data?.topics ?? [];
  const knowledgeFeed = feedQuery.data?.feed ?? [];
  const isPending = !roomsQuery.isFetched || !topicsQuery.isFetched || !feedQuery.isFetched;
  const hasError = [roomsQuery, topicsQuery, feedQuery].some(
    (q) => q.isFetched && q.data === undefined,
  );

  function handleTopicPlay(topicName: string): void {
    if (setSearchQuery) setSearchQuery(topicName);
    setTimeout(() => {
      roomsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }

  function handleJoinRoom(): void {
    if (setScreen) setScreen('study');
  }

  const q = searchQuery.trim().toLowerCase();

  const filteredTopics = q
    ? topics.filter(
        (t) =>
          t.name.toLowerCase().includes(q) || (t.category || '').toLowerCase().includes(q),
      )
    : topics;

  const filteredRooms = q
    ? rooms.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          (r.topic || '').toLowerCase().includes(q) ||
          (r.hostName || '').toLowerCase().includes(q),
      )
    : rooms;

  if (isPending) {
    return (
      <Page>
        <div className="flex items-center justify-center py-24">
          <LoaderCircle className="animate-spin text-primary" size={24} />
        </div>
      </Page>
    );
  }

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

      {q && (
        <Card className="p-4 md:p-4 mb-6 flex items-center gap-3">
          <Search size={16} className="text-fg-muted shrink-0" />
          <span className="text-sm text-fg-muted flex-1 min-w-0 break-words">
            Showing results for <span className="text-fg font-bold">&quot;{searchQuery}&quot;</span>
            {filteredRooms.length > 0 && (
              <span className="ml-2 text-fg-muted">
                — {filteredRooms.length} room{filteredRooms.length !== 1 ? 's' : ''} found
              </span>
            )}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Clear search"
            onClick={() => setSearchQuery && setSearchQuery('')}
          >
            <X size={16} />
          </Button>
        </Card>
      )}

      <div className="space-y-8 md:space-y-12">
        <ActiveRoomsSection
          query={q}
          searchQuery={searchQuery}
          filteredRooms={filteredRooms}
          roomsSectionRef={roomsSectionRef}
          onJoinRoom={handleJoinRoom}
        />

        <TrendingTopicsSection
          query={q}
          topics={topics}
          filteredTopics={filteredTopics}
          onTopicPlay={handleTopicPlay}
          onJoinRoom={handleJoinRoom}
        />

        {!q && <KnowledgeFeedSection knowledgeFeed={knowledgeFeed} />}
      </div>
    </Page>
  );
};

export default Explore;
