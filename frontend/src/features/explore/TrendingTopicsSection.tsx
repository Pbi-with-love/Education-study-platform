import React from 'react';
import { ArrowRight, Flame, Users } from 'lucide-react';
import type { TrendingTopic } from '@nexus/contracts';
import { Badge, getCategoryBadgeVariant } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { counted } from '../progress';
import { StudyMotif } from './components/StudyMotif';

interface TrendingTopicsSectionProps {
  query: string;
  topics: TrendingTopic[];
  filteredTopics: TrendingTopic[];
  onTopicPlay: (topicSlug: string) => void;
}

function topicMotifTone(category?: string | null): string {
  if (category === 'programming') return 'text-primary';
  if (category === 'engineering') return 'text-accent';
  return 'text-fg-muted';
}

const TrendingTopicsSection: React.FC<TrendingTopicsSectionProps> = ({
  query,
  topics,
  filteredTopics,
  onTopicPlay,
}) => {
  if (query && filteredTopics.length === 0) {
    return null;
  }

  const displayedTopics = (query ? filteredTopics : topics).slice(0, 6);

  return (
    <section>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
          <Flame className="text-accent shrink-0" size={20} />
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
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={getCategoryBadgeVariant(topic.category)}>
                      {topic.category || 'general'}
                    </Badge>
                    {topic.levelHint && <Badge variant="neutral">{topic.levelHint}</Badge>}
                  </div>
                  <StudyMotif variant="topic" className={topicMotifTone(topic.category)} />
                </div>
                <h4
                  title={topic.name}
                  className="text-base font-bold text-fg mb-2 break-words line-clamp-2"
                >
                  {topic.name}
                </h4>
                <div className="mb-4 flex items-center gap-2 text-sm text-fg-muted tabular-nums">
                  <Users size={16} className="shrink-0" aria-hidden="true" />
                  <span>
                    {counted(topic.learnerCount, 'learner')}
                    {topic.roomCount > 0 ? ` · ${counted(topic.roomCount, 'room')}` : ''}
                  </span>
                </div>
                <div className="mt-auto pt-4 border-t border-line flex items-center justify-end">
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full justify-between"
                    onClick={() => onTopicPlay(topic.slug)}
                    aria-label={actionLabel}
                  >
                    {query ? 'Open study rooms' : 'Find rooms'}
                    <ArrowRight size={16} aria-hidden="true" />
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
