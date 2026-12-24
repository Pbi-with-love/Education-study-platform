import React from 'react';
import { Sparkles, BookOpen, MessageSquare } from 'lucide-react';
import type { KnowledgeFeedItem } from '@nexus/contracts';

interface KnowledgeFeedSectionProps {
  knowledgeFeed: KnowledgeFeedItem[];
}

const KnowledgeFeedSection: React.FC<KnowledgeFeedSectionProps> = ({ knowledgeFeed }) => (
  <section>
    <div className="flex items-center justify-between mb-6 md:mb-8">
      <h3 className="text-lg md:text-xl font-bold flex items-center gap-2">
        <Sparkles className="text-purple-400" size={20} /> Community Knowledge Feed
      </h3>
      <span className="text-xs text-fg-subtle">Top voted moments across all rooms</span>
    </div>

    {knowledgeFeed.length === 0 ? (
      <div className="glass rounded-2xl p-8 text-center">
        <p className="text-fg-muted text-sm">No knowledge moments yet. React to messages in study rooms to surface them here!</p>
      </div>
    ) : (
      <div className="space-y-3 md:space-y-4">
        {knowledgeFeed.map((item) => (
          <div key={item.id} className="glass rounded-2xl p-4 md:p-5">
            <div className="flex items-start gap-4">
              <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-white/5">
                <MessageSquare size={16} className="text-fg-muted" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-white/80 leading-relaxed mb-2">{item.body}</p>
                <div className="flex items-center gap-3 text-[10px] text-fg-subtle">
                  <span>{item.senderName}</span>
                  {item.roomTitle && (
                    <>
                      <span>·</span>
                      <span className="flex items-center gap-1">
                        <BookOpen size={10} /> {item.roomTitle}
                      </span>
                    </>
                  )}
                  {item.reactionCount > 0 && (
                    <>
                      <span>·</span>
                      <span>👍 {item.reactionCount}</span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    )}
  </section>
);

export default KnowledgeFeedSection;
