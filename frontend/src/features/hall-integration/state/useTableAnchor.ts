import { useEffect, useRef, useState } from 'react';
import type { AnchorId } from '@nexus/contracts';
import { getHallSeating } from '../../../services/hallService';

/**
 * The table this room holds in the hall, or null while unknown or without a place.
 * An answer is kept for the stay; a failed read is tried again when `retryKey` changes.
 */
export function useTableAnchor(
  roomId: string,
  sessionId: string | null,
  seated: boolean,
  retryKey: string,
): AnchorId | null {
  const key = `${roomId}:${sessionId}`;
  const [read, setRead] = useState<{ key: string; anchorId: AnchorId | null }>();
  const answered = useRef<string>(undefined);

  useEffect(() => {
    if (!seated || answered.current === key) return;
    const controller = new AbortController();
    // shortcut: read once per stay; re-read on `tables` invalidations if a room can move mid-session.
    getHallSeating([roomId], controller.signal).then(
      (res) => {
        const table = res.tables.find((entry) => entry.roomId.toLowerCase() === roomId.toLowerCase());
        answered.current = key;
        setRead({ key, anchorId: table?.anchorId ?? null });
      },
      () => {}, // No answer means no place for now: the room stays 2D.
    );
    return () => controller.abort();
  }, [seated, key, roomId, retryKey]);

  return seated && read?.key === key ? read.anchorId : null;
}
