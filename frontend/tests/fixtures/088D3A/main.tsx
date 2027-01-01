import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { RoomSeating } from '@nexus/contracts';
import { HallTableScene, type HallPhase } from '../../../src/features/hall';
import '../../../src/index.css';
import { seatingAt } from './sampleData';

const initial = seatingAt(1, [1, 3, 4, 6]);

function Fixture() {
  const [seating, setSeating] = useState<RoomSeating | null>(initial);
  const [mount, setMount] = useState(0);
  const [title, setTitle] = useState('Language lab');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [phase, setPhase] = useState<HallPhase>('loading');
  const [controls, setControls] = useState(true);
  const [compact, setCompact] = useState(false);

  function updatePeople() {
    const next = seatingAt(5, [1, 3]);
    next.seats[0].look.revision += 1;
    next.seats[0].look.appearance.topColor = 'berry';
    next.seats[1].seatId = 's05';
    setSeating(next);
  }

  return (
    <main className="relative h-dvh overflow-hidden bg-surface">
      <div id="stage" className={compact ? 'h-2/3 w-3/4' : 'size-full'}>
        <HallTableScene
          key={mount}
          anchorId="L1"
          title={title}
          seating={seating}
          reducedMotion={reducedMotion}
          onPhaseChange={setPhase}
        />
      </div>
      {controls && (
        <div className="absolute inset-x-0 top-0 flex flex-wrap items-center gap-2 bg-surface p-2 text-sm text-fg">
          <output aria-label="Scene phase">{phase}</output>
          <button onClick={() => setSeating(seatingAt(2, []))}>Empty</button>
          <button onClick={() => setSeating(seatingAt(3, [3]))}>One</button>
          <button onClick={() => setSeating(seatingAt(4, [1, 2, 3, 4, 5, 6, 7]))}>Full with overflow</button>
          <button onClick={updatePeople}>Update people</button>
          <button onClick={() => setSeating(null)}>Clear seating</button>
          <button onClick={() => setSeating(initial)}>Reference seating</button>
          <button onClick={() => setTitle('')}>Blank plate</button>
          <button onClick={() => setMount((value) => value + 1)}>Remount</button>
          <button onClick={() => setReducedMotion((value) => !value)}>Toggle reduced motion</button>
          <button onClick={() => setCompact((value) => !value)}>Resize stage</button>
          <button onClick={() => setControls(false)}>Hide fixture controls</button>
        </div>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><Fixture /></React.StrictMode>);
