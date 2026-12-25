import { useCallback, useEffect, useRef, useState } from 'react';

interface Leaving {
  id: string;
  index: number;
  message: string;
}

/**
 * When a row goes, focus moves to the row that took its place, or to the panel, and a status says
 * what happened. Rows carry `data-row`; the panel is the element that gets `panelRef`.
 */
export function useLeavingRows(ids: readonly string[]) {
  const panelRef = useRef<HTMLDivElement>(null);
  const leavingRef = useRef<Leaving | null>(null);
  const goneAtRef = useRef<number | null>(null);
  const [status, setStatus] = useState('');

  const focusAt = useCallback((index: number) => {
    const rows = panelRef.current?.querySelectorAll('[data-row]') ?? [];
    const row = rows[Math.min(index, rows.length - 1)];
    const target = row?.querySelector<HTMLElement>('button') ?? panelRef.current;
    target?.focus();
  }, []);

  useEffect(() => {
    const leaving = leavingRef.current;
    if (!leaving || ids.includes(leaving.id)) return;
    leavingRef.current = null;
    goneAtRef.current = leaving.index;
    setStatus(leaving.message);
    focusAt(leaving.index);
  });

  return {
    panelRef,
    status,
    /** Call before the command: the row may go before its answer reaches the caller. */
    expect: (id: string, message: string) => {
      setStatus('');
      goneAtRef.current = null;
      leavingRef.current = { id, index: ids.indexOf(id), message };
    },
    keep: () => {
      leavingRef.current = null;
    },
    /** For a dialog that closes after its row has gone: it holds the focus until then. */
    refocus: () => {
      if (goneAtRef.current !== null) focusAt(goneAtRef.current);
    },
  };
}
