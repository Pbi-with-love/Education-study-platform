import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Flame,
  Activity,
  Users,
  Play,
  LoaderCircle,
  Sparkles,
  BookOpen,
  MessageSquare,
  BrainCircuit,
  Search,
  X,
} from 'lucide-react';
import { http } from '../lib/http';

const TOPIC_GRADIENTS = [
  'from-blue-500 to-cyan-400',
  'from-purple-500 to-pink-500',
  'from-orange-500 to-yellow-500',
  'from-green-500 to-teal-400',
  'from-red-500 to-orange-400',
  'from-indigo-500 to-blue-400',
  'from-pink-500 to-rose-400',
  'from-cyan-500 to-blue-400',
];

const CATEGORY_COLORS = {
  programming: 'bg-blue-500/20 text-blue-300',
  engineering: 'bg-purple-500/20 text-purple-300',
  'data-science': 'bg-cyan-500/20 text-cyan-300',
  default: 'bg-white/10 text-white/50',
};

const Explore = ({ setScreen, currentUser, searchQuery = '', setSearchQuery }) => {
  const [rooms, setRooms] = useState([]);
  const [topics, setTopics] = useState([]);
  const [knowledgeFeed, setKnowledgeFeed] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const roomsSectionRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const [roomsRes, topicsRes, feedRes] = await Promise.allSettled([
          http('/api/rooms'),
          http('/api/topics/trending'),
          http('/api/rooms/knowledge-feed'),
        ]);
        if (cancelled) return;
        if (roomsRes.status === 'fulfilled') setRooms(roomsRes.value.publicRooms || []);
        if (topicsRes.status === 'fulfilled') setTopics(topicsRes.value.topics || []);
        if (feedRes.status === 'fulfilled') setKnowledgeFeed(feedRes.value.feed || []);
      } catch (err) {
        if (!cancelled) setError('Failed to load explore data.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    const interval = setInterval(() => { if (!cancelled) load(); }, 10_000);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  function handleTopicPlay(topicName) {
    if (setSearchQuery) setSearchQuery(topicName);
    setTimeout(() => {
      roomsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }

  function handleJoinRoom() {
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

  if (loading) {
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
        <p className="text-white/40 text-sm md:text-base">Discover active study nodes and trending knowledge clusters.</p>
      </header>

      {error && (
        <div className="mb-6 glass rounded-2xl p-4 text-red-300 text-sm">{error}</div>
      )}

      {/* Search result banner */}
      {q && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 flex items-center gap-3 glass rounded-2xl px-4 py-3"
        >
          <Search size={16} className="text-blue-400 shrink-0" />
          <span className="text-sm text-white/60 flex-1">
            Showing results for <span className="text-white font-semibold">"{searchQuery}"</span>
            {filteredRooms.length > 0 && (
              <span className="ml-2 text-white/40">— {filteredRooms.length} room{filteredRooms.length !== 1 ? 's' : ''} found</span>
            )}
          </span>
          <button
            onClick={() => setSearchQuery && setSearchQuery('')}
            className="p-1 rounded-lg hover:bg-white/10 text-white/40 hover:text-white transition-colors"
          >
            <X size={14} />
          </button>
        </motion.div>
      )}

      {/* Trending Topics */}
      {!q && (
        <section className="mb-12 md:mb-16">
          <div className="flex items-center justify-between mb-6 md:mb-8">
            <h3 className="text-lg md:text-xl font-bold flex items-center gap-2">
              <Flame className="text-orange-500" size={20} /> Trending Topics
            </h3>
          </div>

          {topics.length === 0 ? (
            <p className="text-white/40 text-sm">No trending topics yet. Topics will appear as rooms are created.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
              {topics.slice(0, 6).map((topic, i) => {
                const gradient = TOPIC_GRADIENTS[i % TOPIC_GRADIENTS.length];
                const catColor = CATEGORY_COLORS[topic.category] || CATEGORY_COLORS.default;
                return (
                  <motion.div
                    key={topic.id || i}
                    whileHover={{ y: -10 }}
                    className="glass rounded-3xl p-5 md:p-6 group cursor-pointer overflow-hidden relative"
                  >
                    <div className={`absolute top-0 right-0 w-32 h-32 bg-gradient-to-br ${gradient} opacity-10 blur-3xl group-hover:opacity-20 transition-opacity`} />
                    <div className="flex items-center gap-2 mb-4">
                      <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${catColor}`}>
                        {topic.category || 'general'}
                      </span>
                      {topic.levelHint && (
                        <span className="px-2 py-1 rounded-full bg-white/5 text-[10px] font-bold text-white/40">
                          {topic.levelHint}
                        </span>
                      )}
                    </div>
                    <h4 className="text-lg md:text-xl font-bold mb-4 leading-tight group-hover:text-blue-400 transition-colors">
                      {topic.name}
                    </h4>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-sm text-white/50">
                        <Users size={14} />
                        <span>{topic.learnerCount} learner{topic.learnerCount !== 1 ? 's' : ''}</span>
                        {topic.roomCount > 0 && (
                          <span className="text-white/30">· {topic.roomCount} room{topic.roomCount !== 1 ? 's' : ''}</span>
                        )}
                      </div>
                      <button
                        onClick={() => handleTopicPlay(topic.name)}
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
      )}

      {/* Filtered topics when searching */}
      {q && filteredTopics.length > 0 && (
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
                  className="glass rounded-3xl p-5 md:p-6 group cursor-pointer overflow-hidden relative"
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
                    <div className="flex items-center gap-2 text-sm text-white/50">
                      <Users size={14} />
                      <span>{topic.learnerCount} learner{topic.learnerCount !== 1 ? 's' : ''}</span>
                    </div>
                    <button
                      onClick={() => handleJoinRoom()}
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
      )}

      {/* Active Study Rooms */}
      <section ref={roomsSectionRef} className="mb-12 md:mb-16">
        <div className="flex items-center justify-between mb-6 md:mb-8">
          <h3 className="text-lg md:text-xl font-bold flex items-center gap-2">
            <Activity className="text-blue-500" size={20} />
            {q ? `Rooms matching "${searchQuery}"` : 'Active Study Rooms'}
          </h3>
          {q && filteredRooms.length > 0 && (
            <span className="text-xs text-white/30">{filteredRooms.length} result{filteredRooms.length !== 1 ? 's' : ''}</span>
          )}
        </div>

        {filteredRooms.length === 0 ? (
          <div className="glass rounded-2xl p-8 text-center">
            {q ? (
              <div>
                <p className="text-white/40 text-sm mb-2">No rooms found for "{searchQuery}".</p>
                <p className="text-white/25 text-xs">Try a different term or create a room in Study Rooms!</p>
              </div>
            ) : (
              <p className="text-white/40 text-sm">No public rooms right now. Be the first to create one in Study Rooms!</p>
            )}
          </div>
        ) : (
          <div className="space-y-3 md:space-y-4">
            {filteredRooms.map((room, i) => (
              <motion.div
                key={room.id}
                initial={q ? { opacity: 0, y: 8 } : false}
                animate={q ? { opacity: 1, y: 0 } : false}
                transition={{ delay: i * 0.04 }}
                className="glass rounded-2xl p-3 md:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between hover:bg-white/[0.07] transition-colors cursor-pointer gap-4 sm:gap-0"
              >
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl bg-white/5 flex items-center justify-center shrink-0">
                    <Users size={20} className="text-white/40" />
                  </div>
                  <div>
                    <h5 className="font-bold text-sm md:text-base">{room.title}</h5>
                    <p className="text-[10px] md:text-xs text-white/40">
                      Hosted by {room.hostName || 'Nexus member'}
                      {room.topic && <span> · {room.topic}</span>}
                      {room.participantCount > 0 && <span> · {room.participantCount} active learner{room.participantCount !== 1 ? 's' : ''}</span>}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between w-full sm:w-auto gap-4 sm:gap-6">
                  <div className="flex items-center gap-2 text-[10px] md:text-xs text-green-400">
                    <span className="w-1.5 h-1.5 md:w-2 md:h-2 rounded-full bg-green-400 animate-pulse" />
                    Live Session
                  </div>
                  <button
                    onClick={handleJoinRoom}
                    className="px-3 md:px-4 py-1.5 md:py-2 rounded-lg bg-white/5 hover:bg-blue-500 transition-all text-xs md:text-sm font-bold"
                  >
                    Join Room
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </section>

      {/* Community Knowledge Feed — hidden while searching */}
      {!q && (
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
      )}
    </div>
  );
};

export default Explore;
