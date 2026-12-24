import React from 'react';
import { Activity } from 'lucide-react';
import type { Room } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';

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
  <section ref={roomsSectionRef}>
    <div className="flex items-center justify-between mb-4">
      <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
        <Activity className="text-accent shrink-0" size={20} />
        {query ? `Rooms matching "${searchQuery}"` : 'Active Study Rooms'}
      </h3>
      {query && filteredRooms.length > 0 && (
        <span className="text-xs text-fg-subtle">
          {filteredRooms.length} result{filteredRooms.length !== 1 ? 's' : ''}
        </span>
      )}
    </div>

    {filteredRooms.length === 0 ? (
      <Card>
        {query ? (
          <div className="space-y-2">
            <p className="text-sm text-fg-muted">No rooms found for &quot;{searchQuery}&quot;.</p>
            <p className="text-xs text-fg-subtle">
              Try a different term or create a room in Study Rooms!
            </p>
          </div>
        ) : (
          <p className="text-sm text-fg-muted">
            No public rooms right now. Be the first to create one in Study Rooms!
          </p>
        )}
      </Card>
    ) : (
      <Card className="p-0 md:p-0 overflow-hidden">
        <div className="divide-y divide-line">
          {filteredRooms.map((room) => (
            <div
              key={room.id}
              className="p-4 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-surface-2 transition-colors duration-150"
            >
              <div className="min-w-0 flex-1">
                <h4
                  title={room.title}
                  className="text-base font-bold text-fg line-clamp-2 break-words"
                >
                  {room.title}
                </h4>
                <p className="mt-1 text-sm text-fg-muted break-words">
                  Hosted by {room.hostName || 'Nexus member'}
                  {room.topic && <span> · {room.topic}</span>}
                  {room.participantCount > 0 && (
                    <span>
                      {' '}
                      · {room.participantCount} active learner
                      {room.participantCount !== 1 ? 's' : ''}
                    </span>
                  )}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0 w-full sm:w-auto">
                <Badge variant="success" className="self-start sm:self-auto">
                  <span className="size-2 rounded-full bg-success" aria-hidden="true" />
                  Live Session
                </Badge>
                <Button
                  type="button"
                  variant="soft"
                  onClick={onJoinRoom}
                  className="w-full sm:w-auto"
                >
                  Join Room
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>
    )}
  </section>
);

export default ActiveRoomsSection;
