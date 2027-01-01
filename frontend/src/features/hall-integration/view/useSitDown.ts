import * as React from 'react';
import { DRAWN_CHAIRS, seatIndex, type HallSceneController } from '../../hall';
import type { HallTable } from './types';

/** Resolves when the learner is seated, or at once where there is nothing to play. */
export type SitDown = (roomId: string, seatId: string | undefined) => Promise<void>;

const LONGEST_MS = 3000;

/** Offers `sitRef` while the hall can animate; returns true while the learner is sitting down. */
export function useSitDown(
  sitRef: React.MutableRefObject<SitDown | null> | undefined,
  controllerRef: React.MutableRefObject<HallSceneController | null>,
  tablesRef: React.MutableRefObject<readonly HallTable[]>,
  enabled: boolean,
): boolean {
  const [sitting, setSitting] = React.useState(false);
  const skipRef = React.useRef<(() => void) | null>(null);

  React.useEffect(() => () => skipRef.current?.(), []);

  React.useEffect(() => {
    if (!sitRef || !enabled) return;
    sitRef.current = (roomId, seatId) => new Promise<void>((resolve) => {
      const anchorId = tablesRef.current.find((table) => table.roomId === roomId)?.anchorId;
      const chair = seatId ? seatIndex(seatId) : -1;
      if (!anchorId || chair < 0 || chair >= DRAWN_CHAIRS || document.visibilityState === 'hidden') {
        resolve();
        return;
      }
      let over = false;
      const finish = () => {
        if (over) return;
        over = true;
        skipRef.current = null;
        clearTimeout(cap);
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('pointerdown', onPointer, true);
        document.removeEventListener('visibilitychange', onHidden);
        delete document.documentElement.dataset.hallSitting;
        setSitting(false);
        resolve();
      };
      // Capture on window: nothing under the animation hears the key or the click.
      const onKey = (event: KeyboardEvent) => {
        if (event.key === 'Tab') return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape') finish();
      };
      const onPointer = (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        finish();
      };
      const onHidden = () => { if (document.visibilityState === 'hidden') finish(); };
      const cap = setTimeout(finish, LONGEST_MS);
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('pointerdown', onPointer, true);
      document.addEventListener('visibilitychange', onHidden);
      skipRef.current = finish;
      // Hides the Preview sheet without taking its pending text from screen readers.
      document.documentElement.dataset.hallSitting = '';
      setSitting(true);
      if (!controllerRef.current?.sitDown?.(anchorId, chair, finish)) finish();
    });
    return () => { sitRef.current = null; };
  }, [sitRef, enabled]);

  return sitting;
}
