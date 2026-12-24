import { useCallback, useEffect, useRef, useState } from 'react';
import type { PomodoroState } from '@nexus/contracts';
import { getPreference, setPreference } from '../../../lib/preferences';
import { onTimerChange, timerAnnouncement } from './rhythm';

interface FocusModeOptions {
  roomId: string | null;
  isLive: boolean;
  timer: PomodoroState | null;
  isLurking: boolean;
  isMicOn: boolean;
  muteMic: () => void;
  announce: (text: string) => void;
}

/** What Focus Mode does on this screen: fold the right column, mute once, hold toasts. */
export function useFocusMode(options: FocusModeOptions) {
  const { roomId, isLive, timer } = options;
  const [enabled, setEnabledState] = useState(() => getPreference('focusMode', true));
  const [folded, setFolded] = useState(false);
  const [holding, setHolding] = useState(false);

  const latestRef = useRef({ ...options, enabled });
  latestRef.current = { ...options, enabled };
  const seenRef = useRef<{ roomId: string | null; timer: PomodoroState | null }>({
    roomId: null,
    timer: null,
  });
  const holdingRef = useRef(false);
  const heldRef = useRef<(() => void)[]>([]);

  const hold = useCallback((next: boolean) => {
    holdingRef.current = next;
    setHolding(next);
    if (!next) heldRef.current.splice(0).forEach((show) => show());
  }, []);

  const apply = useCallback(
    (prev: PomodoroState | null, next: PomodoroState | null, on: boolean) => {
      const { isLurking, isMicOn, muteMic, announce } = latestRef.current;
      const actions = onTimerChange(prev, next, on);
      // Read the mic before muting: the text depends on it.
      const text = timerAnnouncement(prev, next, {
        enabled: on,
        micWasOn: !isLurking && isMicOn,
      });
      if (actions.fold) setFolded(true);
      // A viewer only folds.
      if (actions.muteMic && !isLurking) muteMic();
      if (actions.unfold) setFolded(false);
      hold(actions.hold && !isLurking);
      if (text) announce(text);
    },
    [hold],
  );

  // Works on the change: the room keeps its old timer until the next snapshot arrives,
  // so a reconnect in the same focus is no change.
  useEffect(() => {
    const seen = seenRef.current;
    if (seen.roomId !== roomId) {
      seenRef.current = { roomId, timer: null };
      setFolded(false);
      hold(false);
    }
    if (!roomId || !isLive || seenRef.current.timer === timer) return;
    const prev = seenRef.current.timer;
    seenRef.current = { roomId, timer };
    apply(prev, timer, latestRef.current.enabled);
  }, [apply, hold, isLive, roomId, timer]);

  const setEnabled = useCallback(
    (next: boolean) => {
      setEnabledState(next);
      setPreference('focusMode', next);
      // Switching on in the middle of a focus is like entering now.
      if (next) apply(null, latestRef.current.timer, true);
      else {
        setFolded(false);
        hold(false);
      }
    },
    [apply, hold],
  );

  const openPanel = useCallback(() => setFolded(false), []);

  const deliverToast = useCallback((show: () => void) => {
    if (holdingRef.current) heldRef.current.push(show);
    else show();
  }, []);

  const dropHeld = useCallback(() => {
    heldRef.current = [];
  }, []);

  return { enabled, setEnabled, folded, holding, openPanel, deliverToast, dropHeld };
}
