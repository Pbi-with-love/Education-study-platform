import React from 'react';
import { motion } from 'motion/react';
import { Activity, Users } from 'lucide-react';
import type { Room } from '@nexus/contracts';

interface ActiveRoomsSectionProps {
  query: string;
  searchQuery: string;
  filteredRooms: Room[];
  roomsSectionRef: React.RefObject<HTMLElement | null>;
  onJoinRoom: () => void;
}

const ActiveRoomsSection: React.FC<ActiveRoomsSectionProps> = ({
  query,
  searchQuery,
  filteredRooms,
  roomsSectionRef,
  onJoinRoom,
}) => (
  <section ref={roomsSectionRef} className="mb-12 md:mb-16">
    <div className="flex items-center justify-between mb-6 md:mb-8">
      <h3 className="text-lg md:text-xl font-bold flex items-center gap-2">
        <Activity className="text-blue-500" size={20} />
        {query ? `Rooms matching "${searchQuery}"` : 'Active Study Rooms'}
      </h3>
      {query && filteredRooms.length > 0 && (
        <span className="text-xs text-fg-subtle">{filteredRooms.length} result{filteredRooms.length !== 1 ? 's' : ''}</span>
      )}
    </div>

    {filteredRooms.length === 0 ? (
      <div className="glass rounded-2xl p-8 text-center">
        {query ? (
          <div>
            <p className="text-fg-muted text-sm mb-2">No rooms found for &quot;{searchQuery}&quot;.</p>
            <p className="text-fg-subtle text-xs">Try a different term or create a room in Study Rooms!</p>
          </div>
        ) : (
          <p className="text-fg-muted text-sm">No public rooms right now. Be the first to create one in Study Rooms!</p>
        )}
      </div>
    ) : (
      <div className="space-y-3 md:space-y-4">
        {filteredRooms.map((room, i) => (
          <motion.div
            key={room.id}
            initial={query ? { opacity: 0, y: 8 } : false}
            animate={query ? { opacity: 1, y: 0 } : false}
            transition={{ delay: i * 0.04 }}
            className="glass rounded-2xl p-3 md:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between hover:bg-white/[0.07] transition-colors gap-4 sm:gap-0"
          >
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl bg-white/5 flex items-center justify-center shrink-0">
                <Users size={20} className="text-fg-muted" />
              </div>
              <div>
                <h4 className="font-bold text-sm md:text-base">{room.title}</h4>
                <p className="text-[10px] md:text-xs text-fg-muted">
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
                type="button"
                onClick={onJoinRoom}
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
);

export default ActiveRoomsSection;
