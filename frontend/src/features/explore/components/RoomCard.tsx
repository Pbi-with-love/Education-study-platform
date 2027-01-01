import React from 'react';
import type { Room, RoomState } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { ROOM_STATE_LABELS } from '../../../lib/roomState';
import { roomTypeLabel } from '../../room';
import { RoomOccupancy } from './RoomOccupancy';
import { StudyMotif } from './StudyMotif';

const STATE_VARIANT = {
  focusing: 'primary',
  break: 'accent',
  open: 'neutral',
} as const satisfies Record<RoomState, string>;

const ATMOSPHERE = {
  focus: {
    label: 'Quiet focus',
    motif: 'focus',
    pillClass: 'bg-primary-tint text-primary',
  },
  discussion: {
    label: 'Open discussion',
    motif: 'discussion',
    pillClass: 'bg-info-tint text-info',
  },
  chill: {
    label: 'Relaxed chill',
    motif: 'chill',
    pillClass: 'bg-accent-tint text-accent',
  },
} as const;

const FALLBACK_ATMOSPHERE = {
  label: 'Study space',
  motif: 'neutral',
  pillClass: 'bg-surface-3 text-fg-muted',
} as const;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const RoomCard: React.FC<{ room: Room; onView: (slug: string) => void }> = ({
  room,
  onView,
}) => {
  const knownType = Object.hasOwn(ATMOSPHERE, room.roomType)
    ? (room.roomType as keyof typeof ATMOSPHERE)
    : null;
  const atmosphere = knownType ? ATMOSPHERE[knownType] : FALLBACK_ATMOSPHERE;
  const safeCapacity =
    Number.isFinite(room.maxCapacity) && room.maxCapacity > 0 ? Math.floor(room.maxCapacity) : 0;
  const safeCount =
    Number.isFinite(room.participantCount) && room.participantCount > 0
      ? Math.floor(room.participantCount)
      : 0;

  return (
    <div className="p-4 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="min-w-0 flex-1 space-y-2">
        <h4 title={room.title} className="text-base font-bold text-fg line-clamp-2 break-words">
          {room.title}
        </h4>
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-slot="room-atmosphere"
            data-room-type={knownType ?? 'unknown'}
            className={`inline-flex items-center gap-1 rounded-full h-6 px-2 text-xs whitespace-nowrap ${atmosphere.pillClass}`}
          >
            <StudyMotif variant={atmosphere.motif} />
            {atmosphere.label}
          </span>
          <p className="text-sm text-fg-muted break-words">
            {[room.topic ?? 'General', room.difficultyLevel, roomTypeLabel(room.roomType)]
              .filter((part): part is string => Boolean(part))
              .map(capitalize)
              .join(' · ')}
          </p>
        </div>
        <p className="text-sm text-fg-muted break-words tabular-nums">
          {safeCount === 1
            ? `Hosted by ${room.hostName || 'Nexus member'} · 1 person online · capacity ${safeCapacity}`
            : `Hosted by ${room.hostName || 'Nexus member'} · ${safeCount} of ${safeCapacity} people online`}
        </p>
        <RoomOccupancy participantCount={room.participantCount} maxCapacity={room.maxCapacity} />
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
