import React from 'react';
import type { LastSessionRoom, RoomState } from '@nexus/contracts';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Card } from '../../../components/ui/card';
import { ROOM_STATE_LABELS } from '../../../lib/roomState';

interface RejoinCardProps {
  room: LastSessionRoom;
  isJoining: boolean;
  errorMessage?: string;
  onRejoin: (room: LastSessionRoom) => void;
  /** The narrow card over the 3D hall: text takes the width, Rejoin wraps below when it must. */
  compact?: boolean;
}

const STATE_VARIANT: Record<RoomState, 'primary' | 'accent' | 'neutral'> = {
  focusing: 'primary',
  break: 'accent',
  open: 'neutral',
};

export const RejoinCard: React.FC<RejoinCardProps> = ({
  room,
  isJoining,
  errorMessage,
  onRejoin,
  compact = false,
}) => {
  const metaParts = [
    room.topic ?? 'General',
    room.hostName ? `Hosted by ${room.hostName}` : null,
    room.participantCount === 1
      ? '1 person online'
      : `${room.participantCount} people online`,
  ].filter(Boolean);

  return (
    <section aria-label="Rejoin">
      <Card
        className={
          compact
            ? 'p-3 flex flex-wrap items-center gap-x-3 gap-y-1'
            : 'p-3 sm:p-4 md:p-6 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:gap-x-4 sm:gap-y-2'
        }
      >
        <div
          className={`${compact ? 'w-full' : 'col-span-2 sm:col-span-1'} min-w-0 flex flex-wrap items-center gap-2`}
        >
          <svg
            aria-hidden="true"
            focusable="false"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-4 shrink-0 text-primary"
          >
            <path d="M5 19h14" />
            <path d="M8 19v-2h5v2" />
            <path d="M10.5 17V9l3-3 3.5 3.5-2.5 2.5" />
            <path d="M16 4v5l2-1.5L20 9V4Z" className="text-accent" />
          </svg>
          <p className="text-xs text-fg-muted">Continue where you left off</p>
          <Badge variant={STATE_VARIANT[room.state]}>
            Status: {ROOM_STATE_LABELS[room.state]}
          </Badge>
        </div>
        <div className={compact ? 'min-w-[min(11rem,100%)] flex-1' : 'contents'}>
        <h3 title={room.title} className="col-span-2 sm:col-span-1 min-w-0 text-base font-bold text-fg break-words line-clamp-2">
          {room.title}
        </h3>
        <p className="min-w-0 text-sm text-fg-muted break-words">{metaParts.join(' · ')}</p>
        </div>
        <Button
          type="button"
          variant="soft"
          className={
            compact
              ? 'ml-auto shrink-0'
              : 'shrink-0 sm:col-start-2 sm:row-start-1 sm:row-span-3 sm:self-center'
          }
          disabled={!room.join.allowed || isJoining}
          aria-busy={isJoining || undefined}
          onClick={() => onRejoin(room)}
        >
          {isJoining ? 'Rejoining...' : 'Rejoin'}
        </Button>
        {!room.join.allowed && (
          <p className="col-span-2 sm:col-span-1 min-w-0 text-sm text-fg-muted">
            This room is full right now.
          </p>
        )}
        {errorMessage && (
          <p role="alert" className="col-span-2 sm:col-span-1 min-w-0 text-sm text-danger">
            {errorMessage}
          </p>
        )}
      </Card>
    </section>
  );
};
