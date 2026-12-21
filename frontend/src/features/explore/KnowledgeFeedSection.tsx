import React from 'react';
import { Sparkles, BookOpen, MessageSquare, BrainCircuit } from 'lucide-react';
import type { KnowledgeFeedItem } from '../../types/api';

interface KnowledgeFeedSectionProps {
  knowledgeFeed: KnowledgeFeedItem[];
}

const KnowledgeFeedSection: React.FC<KnowledgeFeedSectionProps> = ({ knowledgeFeed }) => (
  <section>
    <div className="flex items-center justify-between mb-6 md:mb-8">
      <h3 className="text-lg md:text-xl font-bold flex items-center gap-2">
        <Sparkles className="text-purple-400" size={20} /> Community Knowledge Feed
      </h3>
      <span className="text-xs text-white/30">Top voted moments across all rooms</span>
    </div>

    {knowledgeFeed.length === 0 ? (
      <div className="glass rounded-2xl p-8 text-center">
        <p className="text-white/40 text-sm">No knowledge moments yet. React to messages in study rooms to surface them here!</p>
      </div>
    ) : (
      <div className="space-y-3 md:space-y-4">
        {knowledgeFeed.map((item) => (
          <div key={item.id} className="glass rounded-2xl p-4 md:p-5">
            <div className="flex items-start gap-4">
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${item.messageType === 'ai' ? 'bg-blue-500/20' : 'bg-white/5'}`}>
                {item.messageType === 'ai' ? (
                  <BrainCircuit size={16} className="text-blue-400" />
                ) : (
                  <MessageSquare size={16} className="text-white/40" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-white/80 leading-relaxed mb-2">{item.body}</p>
                <div className="flex items-center gap-3 text-[10px] text-white/30">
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
              {item.messageType === 'ai' && (
                <span className="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 text-[10px] font-bold shrink-0">AI</span>
              )}
            </div>
          </div>
        ))}
      </div>
    )}
  </section>
);

export default KnowledgeFeedSection;
