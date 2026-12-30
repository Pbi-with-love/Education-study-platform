import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box } from 'lucide-react';
import { Button } from '../../../src/components/ui/button';
import { Card, CardTitle } from '../../../src/components/ui/card';
import {
  DEFAULT_HALL_LAYOUT,
  HallScene,
  type HallDebugSnapshot,
  type HallSceneHandle,
} from '../../../src/features/hall';

type FixtureMode = '3d' | '2d';

interface Hall088ABridge {
  getSnapshot: () => HallDebugSnapshot | null;
  remount: () => void;
  setContainerSize: (width: number | null, height: number | null) => void;
  triggerContextLost: () => void;
  setFailLoad: (fail: boolean) => void;
  projectFloor: (x: number, y: number) => { x: number; y: number; visible: boolean } | null;
  setMode: (mode: FixtureMode) => void;
}

declare global {
  interface Window {
    __hall088A?: Hall088ABridge;
  }
}

interface InitialFixtureConfig {
  clean: boolean;
  mode: FixtureMode;
  failLoad: boolean;
  reduced: boolean | undefined;
}

function parseInitialConfig(): InitialFixtureConfig {
  if (typeof window === 'undefined') {
    return { clean: false, mode: '3d', failLoad: false, reduced: undefined };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    clean: params.get('clean') === '1',
    mode: params.get('mode') === '2d' ? '2d' : '3d',
    failLoad: params.get('failLoad') === '1',
    reduced: params.get('reduced') === '1' ? true : undefined,
  };
}

export function HallFixture() {
  const initial = useMemo(parseInitialConfig, []);
  const [mode, setMode] = useState<FixtureMode>(initial.mode);
  const [failLoad, setFailLoad] = useState<boolean>(initial.failLoad);
  const [mountKey, setMountKey] = useState(0);
  const [containerSize, setContainerSizeState] = useState<{
    width: number | null;
    height: number | null;
  }>({ width: null, height: null });

  const handleRef = useRef<HallSceneHandle | null>(null);

  const handleDebugHandle = useCallback((handle: HallSceneHandle | null) => {
    handleRef.current = handle;
  }, []);

  useEffect(() => {
    window.__hall088A = {
      getSnapshot: () => handleRef.current?.getSnapshot() ?? null,
      remount: () => setMountKey((k) => k + 1),
      setContainerSize: (width, height) => setContainerSizeState({ width, height }),
      triggerContextLost: () => handleRef.current?.simulateContextLoss(),
      setFailLoad: (fail) => setFailLoad(fail),
      projectFloor: (x, y) => handleRef.current?.projectFloorPoint(x, y) ?? null,
      setMode: (nextMode) => setMode(nextMode),
    };
    return () => {
      delete window.__hall088A;
    };
  }, []);

  const tableEntries = useMemo(() => Object.entries(DEFAULT_HALL_LAYOUT.tables), []);

  if (mode === '2d') {
    return (
      <main className="min-h-dvh w-full bg-surface px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <header className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-fg md:text-3xl">
                Reading Hall
              </h1>
              <p className="mt-1 text-sm text-fg-muted">
                The sample tables in {DEFAULT_HALL_LAYOUT.subject}, as a list.
              </p>
            </div>
            <Button type="button" variant="default" onClick={() => setMode('3d')}>
              <Box className="size-4" aria-hidden="true" />
              <span>Return to 3D hall</span>
            </Button>
          </header>

          <Card className="p-0 md:p-0 overflow-hidden">
            <div className="border-b border-line px-4 py-3 md:px-6 md:py-4">
              <CardTitle>Tables</CardTitle>
            </div>
            <ul className="divide-y divide-line">
              {tableEntries.map(([id, name]) => (
                <li
                  key={id}
                  className="flex items-center justify-between gap-4 px-4 py-3 md:px-6 md:py-4"
                >
                  <span className="text-base font-bold text-fg">{name}</span>
                  <span className="text-xs text-fg-muted">{DEFAULT_HALL_LAYOUT.subject}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </main>
    );
  }

  const stageStyle: React.CSSProperties =
    containerSize.width !== null && containerSize.height !== null
      ? { width: `${containerSize.width}px`, height: `${containerSize.height}px` }
      : { width: '100%', height: '100dvh' };

  return (
    <div className="overflow-hidden bg-surface" style={stageStyle}>
      <HallScene
        key={mountKey}
        layout={DEFAULT_HALL_LAYOUT}
        assetBaseUrl={failLoad ? '/hall-missing/' : '/hall/'}
        hideControls={initial.clean}
        reducedMotion={initial.reduced}
        onExit2D={() => setMode('2d')}
        onDebugHandle={handleDebugHandle}
      />
    </div>
  );
}
