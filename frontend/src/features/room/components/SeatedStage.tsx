import React, { useState, useSyncExternalStore } from 'react';
import type { AnchorId, RoomSeating } from '@nexus/contracts';
import { HallTableScene, type HallPhase } from '../../hall';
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
  const [phase, setPhase] = useState<HallPhase>('loading');
  const reducedMotion = useSyncExternalStore(subscribeMotion, prefersReducedMotion);

  // First in the column and all of its height; goals and timer controls scroll below.
  return (
    <div
      role="img"
      aria-label="Your table in 3D"
      data-phase={phase}
      className={STAGE_FRAME_CLASS}
    >
      <div className="absolute inset-0">
        <HallTableScene
          anchorId={anchorId}
          title={title}
          seating={seating}
          reducedMotion={reducedMotion}
          onPhaseChange={(next) => {
            setPhase(next);
            if (next === 'context-lost' || next === 'error' || next === 'unsupported') onFail(next);
          }}
        />
      </div>
      {phase !== 'ready' && (
        <p className="absolute inset-0 flex items-center justify-center text-sm text-fg-muted">
          Setting the table…
        </p>
      )}
    </div>
  );
};
