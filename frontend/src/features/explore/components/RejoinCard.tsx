import React from 'react';
import type { LastSessionRoom } from '@nexus/contracts';
import { Button } from '../../../components/ui/button';
import { Card } from '../../../components/ui/card';
import { STATE_BADGE } from './RoomCard';

interface RejoinCardProps {
  room: LastSessionRoom;
  isJoining: boolean;
  errorMessage?: string;
  onRejoin: (room: LastSessionRoom) => void;
}

export const RejoinCard: React.FC<RejoinCardProps> = ({
  room,
  isJoining,
  errorMessage,
  onRejoin,
}) => (
  <section aria-label="Rejoin">
    <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <p className="text-xs text-fg-muted">Continue where you left off</p>
        <h3 className="text-base font-bold text-fg break-words line-clamp-2">{room.title}</h3>
        <p className="text-sm text-fg-muted">
          {room.topic ?? 'General'} · {(STATE_BADGE[room.state] ?? STATE_BADGE.open).label} ·{' '}
          {room.participantCount === 1
            ? '1 person online'
            : `${room.participantCount} people online`}
        </p>
        {!room.join.allowed && (
          <p className="text-sm text-fg-muted">This room is full right now.</p>
        )}
        {errorMessage && (
          <p role="alert" className="text-sm text-danger">
            {errorMessage}
          </p>
        )}
      </div>
      <Button
        type="button"
        variant="soft"
        className="shrink-0"
        disabled={!room.join.allowed || isJoining}
        onClick={() => onRejoin(room)}
      >
        Rejoin
      </Button>
    </Card>
  </section>
);
