import { useEffect, useRef } from 'react';

/**
 * TanStack Query v5 watches visibilitychange; this also reloads when the window gains focus,
 * deferring if a "Load more" page is currently in flight (pattern from 046).
 */
export function useFocusRefetch(
  refetch: (options?: { cancelRefetch?: boolean }) => Promise<unknown>,
  isFetchingNextPage: boolean,
  enabled = true,
) {
  const owesReload = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    const reload = () => {
      if (isFetchingNextPage) owesReload.current = true;
      else void refetch({ cancelRefetch: false });
    };
    if (owesReload.current && !isFetchingNextPage) {
      owesReload.current = false;
      reload();
    }
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [refetch, isFetchingNextPage, enabled]);
}
