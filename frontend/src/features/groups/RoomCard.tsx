import React, { useId } from 'react';
import { AlertCircle, BookOpen } from 'lucide-react';
import type { Room } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { adminViewText, lastSessionSeenText } from '../../lib/privacyTexts';
import { ROOM_STATE_LABELS } from '../../lib/roomState';
import { BlockTitle, GreyLine, PartFailed, type PartStatus } from './parts';

export const IN_OTHER_ROOM = 'You are in another room right now. Leave it first.';

const STATE_VARIANT = { focusing: 'primary', break: 'accent', open: 'neutral' } as const;

interface RoomCardProps {
  room: Room | null | undefined;
  status: PartStatus;
  isOpening: boolean;
  error: string;
  inOtherRoom: boolean;
  onOpen: () => void;
  onRetry: () => void;
}

export const RoomCard: React.FC<RoomCardProps> = ({
  room,
  status,
  isOpening,
  error,
  inOtherRoom,
  onOpen,
  onRetry,
}) => {
  const hint = useId();
  const open = status === 'loaded' ? room : null;
  return (
    <Card className="space-y-4">
      <BlockTitle icon={BookOpen}>Study room</BlockTitle>
      {status === 'loading' && <GreyLine />}
      {status === 'failed' && <PartFailed onRetry={onRetry} />}
      {open && (
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant={STATE_VARIANT[open.state]}>{ROOM_STATE_LABELS[open.state]}</Badge>
          <p className="text-sm text-fg-muted tabular-nums">
            {open.participantCount} {open.participantCount === 1 ? 'person' : 'people'} online
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm text-danger">
          <AlertCircle size={16} className="mt-1 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      <Button
        type="button"
        className="w-full sm:w-auto"
        disabled={status === 'loading' || isOpening || inOtherRoom}
        aria-describedby={inOtherRoom ? hint : undefined}
        onClick={onOpen}
      >
        {isOpening ? 'Opening...' : open ? 'Go to the study room' : 'Open the study room'}
      </Button>
      {inOtherRoom && (
        <p id={hint} className="text-sm text-fg-muted">
          {IN_OTHER_ROOM}
        </p>
      )}
      <div className="space-y-1 text-xs text-fg-muted max-w-prose">
        <p>{lastSessionSeenText}</p>
        <p>{adminViewText("the group's room")}</p>
      </div>
    </Card>
  );
};
