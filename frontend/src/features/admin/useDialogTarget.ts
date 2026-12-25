import { useCallback, useRef, useState } from 'react';

/** Which row a dialog is about, and where the focus goes when it closes. */
export function useDialogTarget<T>() {
  // The value stays after closing, so the dialog keeps its words while it fades.
  const [state, setState] = useState<{ target: T; open: boolean } | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const show = useCallback((target: T, opener: HTMLElement) => {
    openerRef.current = opener;
    setState({ target, open: true });
  }, []);
  const close = useCallback(() => setState((now) => now && { ...now, open: false }), []);
  // The button that opened it, or the heading of the page when its row is gone.
  const restoreFocus = useCallback(() => {
    if (openerRef.current?.isConnected) {
      openerRef.current.focus();
      return;
    }
    const heading = document.querySelector<HTMLElement>('[role="main"] h2');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }, []);

  return { target: state?.target ?? null, open: state?.open ?? false, show, close, restoreFocus };
}
