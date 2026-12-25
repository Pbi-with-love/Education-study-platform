import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Pattern from 046: when a row leaves, focus moves to the row that took its place
 * (or the panel/heading) and a polite status announces what happened.
 */
export function useLeavingRows(ids: readonly string[], onStatus?: (message: string) => void) {
  const panelRef = useRef<HTMLDivElement>(null);
  const leavingRef = useRef(new Map<string, string>());
  const previousRef = useRef(ids);
  const goneAtRef = useRef<number | null>(null);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;
  const [status, setStatus] = useState('');

  const focusAt = useCallback((index: number) => {
    const rows = panelRef.current?.querySelectorAll('[data-row]') ?? [];
    const row = rows[Math.min(index, rows.length - 1)];
    const target = row?.querySelector<HTMLElement>('button:not(:disabled)') ?? panelRef.current;
    target?.focus();
  }, []);

  useEffect(() => {
    const before = previousRef.current;
    previousRef.current = ids;
    const gone = [...leavingRef.current].filter(([id]) => !ids.includes(id));
    if (gone.length === 0) return;
    for (const [id] of gone) leavingRef.current.delete(id);
    const index = Math.max(before.indexOf(gone[0][0]), 0);
    goneAtRef.current = index;
    const message = gone.map(([, msg]) => msg).join(' ');
    setStatus(message);
    onStatusRef.current?.(message);
    focusAt(index);
  });

  return {
    panelRef,
    status,
    expect: (id: string, message: string) => {
      goneAtRef.current = null;
      leavingRef.current.set(id, message);
    },
    keep: (id: string) => {
      leavingRef.current.delete(id);
    },
    refocus: () => {
      if (goneAtRef.current !== null) focusAt(goneAtRef.current);
    },
  };
}
