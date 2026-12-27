import React from 'react';
import { cn } from '../../../lib/utils';

type OccupancyState = 'empty' | 'occupied' | 'full';

interface RoomOccupancyProps {
  participantCount: number;
  maxCapacity: number;
}

const FILL_CLASSES: Record<OccupancyState, string> = {
  empty: 'bg-surface-3',
  occupied: 'bg-primary',
  full: 'bg-warning',
};

export const RoomOccupancy: React.FC<RoomOccupancyProps> = ({
  participantCount,
  maxCapacity,
}) => {
  const safeCapacity =
    Number.isFinite(maxCapacity) && maxCapacity > 0 ? Math.floor(maxCapacity) : 0;
  const safeCount =
    Number.isFinite(participantCount) && participantCount > 0 ? Math.floor(participantCount) : 0;
  const ratio = safeCapacity > 0 ? Math.min(1, Math.max(0, safeCount / safeCapacity)) : 0;
  const fillPercent = Math.round(ratio * 100);

  let state: OccupancyState = 'occupied';
  if (safeCount === 0) {
    state = 'empty';
  } else if (safeCapacity > 0 && safeCount >= safeCapacity) {
    state = 'full';
  }

  let statusText: string;
  if (state === 'empty') {
    statusText =
      safeCapacity > 0
        ? `Empty · ${safeCapacity} ${safeCapacity === 1 ? 'seat' : 'seats'} open`
        : 'Empty';
  } else if (state === 'full') {
    statusText = 'Full · View room details';
  } else {
    const remaining = Math.max(0, safeCapacity - safeCount);
    statusText = `${remaining} ${remaining === 1 ? 'seat' : 'seats'} open`;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="h-2 w-full max-w-48 rounded-full bg-surface-3 overflow-hidden">
        <div
          data-slot="occupancy-bar"
          data-occupancy-state={state}
          style={{ width: `${fillPercent}%` }}
          className={cn('h-full rounded-full', FILL_CLASSES[state])}
        />
      </div>
      <span
        className={cn(
          'text-xs tabular-nums',
          state === 'full' ? 'text-warning' : 'text-fg-muted',
        )}
      >
        {statusText}
      </span>
    </div>
  );
};
