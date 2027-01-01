import React, { useState, useSyncExternalStore } from 'react';
import type { AnchorId, RoomSeating } from '@nexus/contracts';
import { HallTableScene, type HallPhase } from '../../hall';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function subscribeMotion(onChange: () => void): () => void {
  const query = window.matchMedia?.(REDUCED_MOTION);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

const prefersReducedMotion = () => window.matchMedia?.(REDUCED_MOTION).matches ?? false;

export type StageFailure = 'context-lost' | 'error' | 'unsupported';

export const STAGE_FAILURE_TEXT: Record<StageFailure, string> = {
  'context-lost': 'The 3D view stopped, so this is the 2D view.',
  error: "Couldn't load the 3D view, so this is the 2D view.",
  unsupported: "3D isn't available on this device.",
};

export const SeatedStage: React.FC<{
  anchorId: AnchorId;
  title: string;
  seating: RoomSeating | null;
  onFail: (failure: StageFailure) => void;
}> = ({ anchorId, title, seating, onFail }) => {
  const [phase, setPhase] = useState<HallPhase>('loading');
  const reducedMotion = useSyncExternalStore(subscribeMotion, prefersReducedMotion);

  // First in the column and most of its height; goals and timer controls scroll below.
  return (
    <div
      role="img"
      aria-label="Your table in 3D"
      data-phase={phase}
      className="relative order-first h-full min-h-48 shrink-0 overflow-hidden rounded-2xl border border-line bg-surface-2 lg:h-3/4"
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
