import React from 'react';
import type { Room, RoomState } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { ROOM_STATE_LABELS } from '../../../lib/roomState';
import { roomTypeLabel } from '../../room';

const STATE_VARIANT = {
  focusing: 'primary',
  break: 'accent',
  open: 'neutral',
} as const satisfies Record<RoomState, string>;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const RoomCard: React.FC<{ room: Room; onView: (slug: string) => void }> = ({
  room,
  onView,
}) => {
  return (
    <div className="p-4 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="min-w-0 flex-1 space-y-1">
        <h4 title={room.title} className="text-base font-bold text-fg line-clamp-2 break-words">
          {room.title}
        </h4>
        <p className="text-sm text-fg-muted break-words">
          {[room.topic ?? 'General', room.difficultyLevel, roomTypeLabel(room.roomType)]
            .filter((part): part is string => Boolean(part))
            .map(capitalize)
            .join(' · ')}
        </p>
        <p className="text-sm text-fg-muted break-words">
          Hosted by {room.hostName || 'Nexus member'} · {room.participantCount} of {room.maxCapacity}{' '}
          people online
        </p>
      </div>
      <div className="flex items-center justify-between gap-3 shrink-0 sm:flex-col sm:items-end">
        <Badge variant={STATE_VARIANT[room.state]}>{ROOM_STATE_LABELS[room.state]}</Badge>
        <Button
          type="button"
          variant="soft"
          aria-label={`View room ${room.title}`}
          onClick={() => onView(room.slug)}
        >
          View room
        </Button>
      </div>
    </div>
  );
};
