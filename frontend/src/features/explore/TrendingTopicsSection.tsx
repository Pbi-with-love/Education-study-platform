import React from 'react';
import { Flame, Search, Users } from 'lucide-react';
import type { TrendingTopic } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { getCategoryBadgeVariant } from './constants';

interface TrendingTopicsSectionProps {
  query: string;
  topics: TrendingTopic[];
  filteredTopics: TrendingTopic[];
  onTopicPlay: (topicName: string) => void;
  onJoinRoom: () => void;
}

const TrendingTopicsSection: React.FC<TrendingTopicsSectionProps> = ({
  query,
  topics,
  filteredTopics,
  onTopicPlay,
  onJoinRoom,
}) => {
  if (query && filteredTopics.length === 0) {
    return null;
  }

  const displayedTopics = (query ? filteredTopics : topics).slice(0, 6);

  return (
    <section>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
          <Flame className="text-fg-muted shrink-0" size={20} />
          {query ? 'Matching Topics' : 'Trending Topics'}
        </h3>
      </div>

      {!query && topics.length === 0 ? (
        <Card>
          <p className="text-sm text-fg-muted">
            No trending topics yet. Topics will appear as rooms are created.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
          {displayedTopics.map((topic, i) => {
            const actionLabel = query
              ? `Open study rooms for ${topic.name}`
              : `Find rooms for ${topic.name}`;

            return (
              <Card key={topic.id || i} className="flex flex-col h-full">
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <Badge variant={getCategoryBadgeVariant(topic.category)}>
                    {topic.category || 'general'}
                  </Badge>
                  {topic.levelHint && <Badge variant="neutral">{topic.levelHint}</Badge>}
                </div>
                <h4 className="text-base font-bold text-fg mb-4 break-words">{topic.name}</h4>
                <div className="mt-auto pt-4 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm text-fg-muted min-w-0">
                    <Users size={16} className="shrink-0" />
                    <span className="truncate">
                      {topic.learnerCount} learner{topic.learnerCount !== 1 ? 's' : ''}
                      {topic.roomCount > 0
                        ? ` · ${topic.roomCount} room${topic.roomCount !== 1 ? 's' : ''}`
                        : ''}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    onClick={query ? onJoinRoom : () => onTopicPlay(topic.name)}
                    aria-label={actionLabel}
                    title={actionLabel}
                  >
                    <Search size={20} />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default TrendingTopicsSection;
