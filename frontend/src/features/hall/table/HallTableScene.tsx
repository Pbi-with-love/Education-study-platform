import { useEffect, useLayoutEffect, useRef } from 'react';

import type { HallTableSceneProps } from './tableState';

export type { HallTableSceneProps } from './tableState';

export function HallTableScene(props: HallTableSceneProps) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  const runtime = useRef<ReturnType<typeof import('./tableRuntime').createTableRuntime>>(undefined);

  useLayoutEffect(() => {
    latest.current = props;
    runtime.current?.update(props);
  }, [props]);

  useEffect(() => {
    const element = canvas.current;
    const container = stage.current;
    if (!element || !container) return;

    let mounted = true;
    const report: HallTableSceneProps['onPhaseChange'] = (...args) => {
      if (mounted) latest.current.onPhaseChange(...args);
    };

    report('loading');
    void import('./tableRuntime').then(({ createTableRuntime }) => {
      if (mounted) runtime.current = createTableRuntime(element, container, () => latest.current, report);
    }).catch((error: unknown) => {
      report('error', error instanceof Error ? error.message : 'Unable to load the table scene.');
    });

    return () => {
      mounted = false;
      runtime.current?.dispose();
      runtime.current = undefined;
    };
  }, []);

  return (
    <div ref={stage} className="relative size-full overflow-hidden">
      <canvas ref={canvas} className="block size-full" aria-hidden="true" />
    </div>
  );
}
