import { useEffect, useState } from 'react';
import type { AnchorId } from '@nexus/contracts';
import { getHallSeating } from '../../../services/hallService';

/** Keep a found place for the stay. Retry a missing place when the room becomes active. */
export function useTableAnchor(
  roomId: string,
  sessionId: string | null,
  seated: boolean,
  active: boolean,
): AnchorId | null {
  const key = `${roomId}:${sessionId}`;
  const [read, setRead] = useState<{ key: string; anchorId: AnchorId }>();
  const anchorId = read?.key === key ? read.anchorId : null;

  useEffect(() => {
    if (!seated || !active || anchorId) return;
    const controller = new AbortController();
    let pending = false;
    function refresh() {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      void getHallSeating([roomId], controller.signal).then(
        (res) => {
          if (controller.signal.aborted) return;
          const table = res.tables.find((entry) => entry.roomId.toLowerCase() === roomId.toLowerCase());
          if (table?.anchorId) setRead({ key, anchorId: table.anchorId });
        },
        () => {}, // The room stays 2D until a place can be read.
      ).finally(() => { pending = false; });
    }

    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [seated, active, anchorId, key, roomId]);

  return seated ? anchorId : null;
}
