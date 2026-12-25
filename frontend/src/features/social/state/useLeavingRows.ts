import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * When a row goes, focus moves to the row that took its place, or to the panel, and a status says
 * what happened. Rows carry `data-row`; the panel is the element that gets `panelRef`.
 */
export function useLeavingRows(ids: readonly string[]) {
  const panelRef = useRef<HTMLDivElement>(null);
  /** Several rows can be on their way out at once: id to what to say. */
  const leavingRef = useRef(new Map<string, string>());
  const previousRef = useRef(ids);
  const goneAtRef = useRef<number | null>(null);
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
    setStatus(gone.map(([, message]) => message).join(' '));
    focusAt(index);
  });

  return {
    panelRef,
    status,
    /** Call before the command: the row may go before its answer reaches the caller. */
    expect: (id: string, message: string) => {
      goneAtRef.current = null;
      leavingRef.current.set(id, message);
    },
    /** The command did not work: the row stays. */
    keep: (id: string) => {
      leavingRef.current.delete(id);
    },
    /** For a dialog that closes after its row has gone: it holds the focus until then. */
    refocus: () => {
      if (goneAtRef.current !== null) focusAt(goneAtRef.current);
    },
  };
}
