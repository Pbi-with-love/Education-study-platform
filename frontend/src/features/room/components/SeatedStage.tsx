import React, { useState, useSyncExternalStore } from 'react';
import type { AnchorId, RoomSeating } from '@nexus/contracts';
import { HallTableScene, type HallPhase } from '../../hall';
import { useSession } from '../../../app/session';
import { SeatOverflow } from '../../hall/SeatOverflow';
import { overflowSeats } from '../../hall/seatIndex';
import { useRoom } from '../state/RoomProvider';
import { STAGE_FRAME_CLASS, type StageFailure } from './stageRules';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function subscribeMotion(onChange: () => void): () => void {
  const query = window.matchMedia?.(REDUCED_MOTION);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

const prefersReducedMotion = () => window.matchMedia?.(REDUCED_MOTION).matches ?? false;

export const SeatedStage: React.FC<{
  anchorId: AnchorId;
  title: string;
  seating: RoomSeating | null;
  onFail: (failure: StageFailure) => void;
}> = ({ anchorId, title, seating, onFail }) => {
  const { currentUser } = useSession();
  const { previewEnabled } = useRoom();
  const overflow = previewEnabled ? overflowSeats(seating?.seats) : 0;
  const [phase, setPhase] = useState<HallPhase>('loading');
  const reducedMotion = useSyncExternalStore(subscribeMotion, prefersReducedMotion);

  // First in the column and all of its height; goals and timer controls scroll below.
  return (
    <div className={STAGE_FRAME_CLASS}>
      <div className="absolute inset-0" role="img" aria-label="Your table in 3D" data-phase={phase}>
        <HallTableScene
          anchorId={anchorId}
          title={title}
          seating={seating}
          selfId={currentUser?.id}
          reducedMotion={reducedMotion}
          onPhaseChange={(next) => {
            setPhase(next);
            if (next === 'context-lost' || next === 'error' || next === 'unsupported') onFail(next);
          }}
        />
      </div>
      {overflow > 0 && (
        <div className="pointer-events-none absolute right-3 top-3 rounded-full border border-line bg-surface px-3 py-1 text-sm text-fg">
          <SeatOverflow count={overflow} />
        </div>
      )}
      {phase !== 'ready' && (
        <p className="absolute inset-0 flex items-center justify-center text-sm text-fg-muted">
          Setting the table…
        </p>
      )}
    </div>
  );
};
