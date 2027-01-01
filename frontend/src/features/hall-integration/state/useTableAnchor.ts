import { useEffect, useState } from 'react';
import type { AnchorId } from '@nexus/contracts';
import { getHallSeating } from '../../../services/hallService';

/** The table this room holds in the hall, or null while unknown or without a place. */
export function useTableAnchor(roomId: string, sessionId: string | null, enabled: boolean): AnchorId | null {
  const key = `${roomId}:${sessionId}`;
  const [read, setRead] = useState<{ key: string; anchorId: AnchorId | null }>();

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    // shortcut: read once per stay; re-read on `tables` invalidations if a room can move mid-session.
    getHallSeating([roomId], controller.signal).then(
      (res) => {
        const table = res.tables.find((entry) => entry.roomId.toLowerCase() === roomId.toLowerCase());
        setRead({ key, anchorId: table?.anchorId ?? null });
      },
      () => {}, // No answer means no place: the room stays 2D.
    );
    return () => controller.abort();
  }, [enabled, key, roomId]);

  return enabled && read?.key === key ? read.anchorId : null;
}
