import React from 'react';
import type { Room } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { LookLink } from './LookLink';
import { formatDate } from './rules';

interface RoomListProps {
  rooms: Room[];
  onClose: (room: Room, opener: HTMLElement) => void;
}

export const RoomList: React.FC<RoomListProps> = ({ rooms, onClose }) => (
  <>
    {rooms.map((room) => (
      <li key={room.id} className="py-6 first:pt-0 last:pb-0 flex flex-col gap-4 md:flex-row md:items-center">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-base font-bold text-fg [overflow-wrap:anywhere]">{room.title}</p>
            {room.visibility === 'private' && <Badge>Private</Badge>}
          </div>
          <p className="text-sm text-fg-muted [overflow-wrap:anywhere]">
            Hosted by {room.hostName ?? 'Deleted account'} · {room.participantCount}{' '}
            {room.participantCount === 1 ? 'person' : 'people'} online · Created {formatDate(room.createdAt)}
          </p>
        </div>
        {room.status === 'active' && (
          <div className="grid grid-cols-2 gap-2 md:flex md:shrink-0">
            <LookLink slug={room.slug} title={room.title} />
            <Button
              type="button"
              variant="secondary"
              aria-label={`Close room ${room.title}`}
              onClick={(event) => onClose(room, event.currentTarget)}
            >
              Close room
            </Button>
          </div>
        )}
      </li>
    ))}
  </>
);
