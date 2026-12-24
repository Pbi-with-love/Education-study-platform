import React from 'react';
import { motion } from 'motion/react';
import { Flame, Users, Play } from 'lucide-react';
import type { TrendingTopic } from '@nexus/contracts';
import { CATEGORY_COLORS, TOPIC_GRADIENTS } from './constants';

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
  if (!query) {
    return (
      <section className="mb-12 md:mb-16">
        <div className="flex items-center justify-between mb-6 md:mb-8">
          <h3 className="text-lg md:text-xl font-bold flex items-center gap-2">
            <Flame className="text-orange-500" size={20} /> Trending Topics
          </h3>
        </div>

        {topics.length === 0 ? (
          <p className="text-fg-muted text-sm">No trending topics yet. Topics will appear as rooms are created.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
            {topics.slice(0, 6).map((topic, i) => {
              const gradient = TOPIC_GRADIENTS[i % TOPIC_GRADIENTS.length];
              const catColor = CATEGORY_COLORS[topic.category] || CATEGORY_COLORS.default;
              return (
                <motion.div
                  key={topic.id || i}
                  whileHover={{ y: -10 }}
                  className="glass rounded-3xl p-5 md:p-6 group overflow-hidden relative"
                >
                  <div className={`absolute top-0 right-0 w-32 h-32 bg-gradient-to-br ${gradient} opacity-10 blur-3xl group-hover:opacity-20 transition-opacity`} />
                  <div className="flex items-center gap-2 mb-4">
                    <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${catColor}`}>
                      {topic.category || 'general'}
                    </span>
                    {topic.levelHint && (
                      <span className="px-2 py-1 rounded-full bg-white/5 text-[10px] font-bold text-fg-subtle">
                        {topic.levelHint}
                      </span>
                    )}
                  </div>
                  <h4 className="text-lg md:text-xl font-bold mb-4 leading-tight group-hover:text-blue-400 transition-colors">
                    {topic.name}
                  </h4>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm text-fg-muted">
                      <Users size={14} />
                      <span>{topic.learnerCount} learner{topic.learnerCount !== 1 ? 's' : ''}</span>
                      {topic.roomCount > 0 && (
                        <span className="text-fg-subtle">· {topic.roomCount} room{topic.roomCount !== 1 ? 's' : ''}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onTopicPlay(topic.name)}
                      aria-label={`Find rooms for ${topic.name}`}
                      title={`Find rooms for ${topic.name}`}
                      className="w-9 h-9 md:w-10 md:h-10 rounded-xl bg-white/5 flex items-center justify-center group-hover:bg-blue-500 group-hover:text-white transition-all"
                    >
                      <Play size={14} />
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  if (filteredTopics.length === 0) return null;

  return (
    <section className="mb-12 md:mb-16">
      <div className="flex items-center justify-between mb-6">
        <h3 className="text-lg md:text-xl font-bold flex items-center gap-2">
          <Flame className="text-orange-500" size={20} /> Matching Topics
        </h3>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
        {filteredTopics.slice(0, 6).map((topic, i) => {
          const gradient = TOPIC_GRADIENTS[i % TOPIC_GRADIENTS.length];
          const catColor = CATEGORY_COLORS[topic.category] || CATEGORY_COLORS.default;
          return (
            <motion.div
              key={topic.id || i}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              whileHover={{ y: -6 }}
              className="glass rounded-3xl p-5 md:p-6 group overflow-hidden relative"
            >
              <div className={`absolute top-0 right-0 w-32 h-32 bg-gradient-to-br ${gradient} opacity-10 blur-3xl group-hover:opacity-20 transition-opacity`} />
              <div className="flex items-center gap-2 mb-4">
                <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${catColor}`}>
                  {topic.category || 'general'}
                </span>
              </div>
              <h4 className="text-lg md:text-xl font-bold mb-4 leading-tight group-hover:text-blue-400 transition-colors">
                {topic.name}
              </h4>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm text-fg-muted">
                  <Users size={14} />
                  <span>{topic.learnerCount} learner{topic.learnerCount !== 1 ? 's' : ''}</span>
                </div>
                <button
                  type="button"
                  onClick={onJoinRoom}
                  aria-label={`Open study rooms for ${topic.name}`}
                  className="w-9 h-9 md:w-10 md:h-10 rounded-xl bg-white/5 flex items-center justify-center group-hover:bg-blue-500 group-hover:text-white transition-all"
                >
                  <Play size={14} />
                </button>
              </div>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
};

export default TrendingTopicsSection;
