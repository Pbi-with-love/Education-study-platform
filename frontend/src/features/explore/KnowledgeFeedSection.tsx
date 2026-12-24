import React from 'react';
import { BookOpen, Sparkles, ThumbsUp } from 'lucide-react';
import type { KnowledgeFeedItem } from '@nexus/contracts';
import { Card } from '../../components/ui/card';

interface KnowledgeFeedSectionProps {
  knowledgeFeed: KnowledgeFeedItem[];
}

const KnowledgeFeedSection: React.FC<KnowledgeFeedSectionProps> = ({ knowledgeFeed }) => (
  <section>
    <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 mb-4">
      <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
        <Sparkles className="text-fg-muted shrink-0" size={20} /> Community Knowledge Feed
      </h3>
      <span className="text-xs text-fg-subtle">Top voted moments across all rooms</span>
    </div>

    {knowledgeFeed.length === 0 ? (
      <Card>
        <p className="text-sm text-fg-muted">
          No knowledge moments yet. React to messages in study rooms to surface them here!
        </p>
      </Card>
    ) : (
      <Card className="p-0 md:p-0 overflow-hidden">
        <div className="divide-y divide-line">
          {knowledgeFeed.map((item) => (
            <div key={item.id} className="p-4 md:p-6">
              <p className="text-sm text-fg max-w-prose mb-2 break-words">{item.body}</p>
              <div className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                <span>{item.senderName}</span>
                {item.roomTitle && (
                  <>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <BookOpen size={12} aria-hidden="true" /> {item.roomTitle}
                    </span>
                  </>
                )}
                {item.reactionCount > 0 && (
                  <>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <ThumbsUp size={12} aria-hidden="true" /> {item.reactionCount}
                    </span>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>
    )}
  </section>
);

export default KnowledgeFeedSection;
