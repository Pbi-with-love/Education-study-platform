import { useCallback, useEffect, useRef, useState } from 'react';

export const QUICK_STUDY_DURATIONS = [25, 50, 90] as const;

export type QuickStudyDuration = (typeof QUICK_STUDY_DURATIONS)[number];

export type QuickStudyStatus = 'idle' | 'running' | 'paused' | 'finished';

interface QuickStudyState {
  durationMinutes: QuickStudyDuration;
  status: QuickStudyStatus;
  remainingMs: number;
  endsAt: number | null;
  completionCount: number;
}

const DEFAULT_DURATION: QuickStudyDuration = 25;

/** Format remaining milliseconds as zero-padded MM:SS using ceiling seconds. */
export function formatQuickStudyTime(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSeconds = Math.ceil(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** Page-local, deadline-driven countdown timer state for solo Quick study blocks. */
export function useQuickStudy(options?: { now?: () => number }) {
  const nowRef = useRef<() => number>(options?.now ?? Date.now);
  nowRef.current = options?.now ?? Date.now;

  const [state, setState] = useState<QuickStudyState>({
    durationMinutes: DEFAULT_DURATION,
    status: 'idle',
    remainingMs: DEFAULT_DURATION * 60_000,
    endsAt: null,
    completionCount: 0,
  });

  const selectDuration = useCallback((minutes: QuickStudyDuration) => {
    setState((prev) => {
      if (prev.status === 'running' || prev.status === 'paused') return prev;
      return {
        ...prev,
        durationMinutes: minutes,
        status: 'idle',
        remainingMs: minutes * 60_000,
        endsAt: null,
      };
    });
  }, []);

  const start = useCallback(() => {
    setState((prev) => {
      if (prev.status === 'running') return prev;
      const totalMs = prev.durationMinutes * 60_000;
      return {
        ...prev,
        status: 'running',
        remainingMs: totalMs,
        endsAt: nowRef.current() + totalMs,
      };
    });
  }, []);

  const pause = useCallback(() => {
    setState((prev) => {
      if (prev.status !== 'running' || prev.endsAt === null) return prev;
      const left = Math.max(0, prev.endsAt - nowRef.current());
      if (left <= 0) {
        return {
          ...prev,
          status: 'finished',
          remainingMs: 0,
          endsAt: null,
          completionCount: prev.completionCount + 1,
        };
      }
      return {
        ...prev,
        status: 'paused',
        remainingMs: left,
        endsAt: null,
      };
    });
  }, []);

  const resume = useCallback(() => {
    setState((prev) => {
      if (prev.status !== 'paused' || prev.remainingMs <= 0) return prev;
      return {
        ...prev,
        status: 'running',
        endsAt: nowRef.current() + prev.remainingMs,
      };
    });
  }, []);

  const end = useCallback(() => {
    setState((prev) => ({
      ...prev,
      status: 'idle',
      remainingMs: prev.durationMinutes * 60_000,
      endsAt: null,
    }));
  }, []);

  useEffect(() => {
    if (state.status !== 'running' || state.endsAt === null) return;
    const deadline = state.endsAt;

    const reconcile = () => {
      const left = Math.max(0, deadline - nowRef.current());
      if (left <= 0) {
        setState((prev) => {
          if (prev.status !== 'running' || prev.endsAt !== deadline) return prev;
          return {
            ...prev,
            status: 'finished',
            remainingMs: 0,
            endsAt: null,
            completionCount: prev.completionCount + 1,
          };
        });
        return;
      }
      setState((prev) => {
        if (prev.status !== 'running' || prev.endsAt !== deadline) return prev;
        return prev.remainingMs === left ? prev : { ...prev, remainingMs: left };
      });
    };

    const intervalId = window.setInterval(reconcile, 1000);
    document.addEventListener('visibilitychange', reconcile);
    window.addEventListener('focus', reconcile);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', reconcile);
      window.removeEventListener('focus', reconcile);
    };
  }, [state.status, state.endsAt]);

  return {
    durationMinutes: state.durationMinutes,
    status: state.status,
    remainingMs: state.remainingMs,
    completionCount: state.completionCount,
    selectDuration,
    start,
    pause,
    resume,
    end,
  };
}
