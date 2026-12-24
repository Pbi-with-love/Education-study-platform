import React, { useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { LoaderCircle, Search, X } from 'lucide-react';
import {
  knowledgeFeedQueryOptions,
  roomLobbyQueryOptions,
  trendingTopicsQueryOptions,
} from '../services/queries';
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
  const hasError = [roomsQuery, topicsQuery, feedQuery].some((q) => q.isFetched && q.data === undefined);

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
    ? topics.filter((t) => t.name.toLowerCase().includes(q) || (t.category || '').toLowerCase().includes(q))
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
      <div className="p-8 flex items-center justify-center min-h-[40vh]">
        <LoaderCircle className="animate-spin text-blue-400" size={32} />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 pb-24 md:pb-8">
      <header className="mb-8 md:mb-12">
        <h2 className="text-3xl md:text-4xl font-display font-bold mb-4">Explore the Network</h2>
        <p className="text-fg-muted text-sm md:text-base">Discover active study nodes and trending knowledge clusters.</p>
      </header>

      {hasError && (
        <div className="mb-6 glass rounded-2xl p-4 text-red-300 text-sm">Failed to load explore data.</div>
      )}

      {/* Search result banner */}
      {q && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 flex items-center gap-3 glass rounded-2xl px-4 py-3"
        >
          <Search size={16} className="text-blue-400 shrink-0" />
          <span className="text-sm text-fg-muted flex-1">
            Showing results for <span className="text-white font-semibold">&quot;{searchQuery}&quot;</span>
            {filteredRooms.length > 0 && (
              <span className="ml-2 text-fg-muted">— {filteredRooms.length} room{filteredRooms.length !== 1 ? 's' : ''} found</span>
            )}
          </span>
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setSearchQuery && setSearchQuery('')}
            className="p-1 rounded-lg hover:bg-white/10 text-fg-muted hover:text-white transition-colors"
          >
            <X size={14} />
          </button>
        </motion.div>
      )}

      <TrendingTopicsSection
        query={q}
        topics={topics}
        filteredTopics={filteredTopics}
        onTopicPlay={handleTopicPlay}
        onJoinRoom={handleJoinRoom}
      />

      <ActiveRoomsSection
        query={q}
        searchQuery={searchQuery}
        filteredRooms={filteredRooms}
        roomsSectionRef={roomsSectionRef}
        onJoinRoom={handleJoinRoom}
      />

      {!q && <KnowledgeFeedSection knowledgeFeed={knowledgeFeed} />}
    </div>
  );
};

export default Explore;
