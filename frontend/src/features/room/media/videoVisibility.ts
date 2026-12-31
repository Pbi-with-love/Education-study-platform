export const DEFAULT_HIDDEN_VIDEO_SUPPRESSION_MS = 60_000;

export type RemotePublicationSource = 'audio' | 'camera' | 'screen';

export interface RemotePublicationInput {
  readonly id: string;
  readonly source: RemotePublicationSource;
  readonly eligible: boolean;
  readonly visible?: boolean;
}

export interface VisibilityTimersLike {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface VisibilitySourceLike {
  readonly hidden: boolean;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

const DOCUMENT_VISIBILITY_POLL_MS = 1_000;

/** Binds document visibility events and a 1 s hidden-state poll for native background tabs. */
export function createDocumentVisibilitySource(doc: Document): VisibilitySourceLike {
  let lastHidden = doc.hidden;
  const listeners = new Set<() => void>();
  let pollTimer: ReturnType<typeof globalThis.setInterval> | null = null;

  const sync = () => {
    const nextHidden = doc.hidden;
    if (nextHidden !== lastHidden) {
      lastHidden = nextHidden;
      for (const listener of [...listeners]) {
        listener();
      }
    }
  };

  const startListening = () => {
    lastHidden = doc.hidden;
    doc.addEventListener('visibilitychange', sync);
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', sync);
      window.addEventListener('blur', sync);
    }
    pollTimer = globalThis.setInterval(sync, DOCUMENT_VISIBILITY_POLL_MS);
  };

  const stopListening = () => {
    doc.removeEventListener('visibilitychange', sync);
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', sync);
      window.removeEventListener('blur', sync);
    }
    if (pollTimer !== null) {
      globalThis.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  return {
    get hidden() {
      return doc.hidden;
    },
    addEventListener(_type: 'visibilitychange', listener: () => void) {
      const wasEmpty = listeners.size === 0;
      listeners.add(listener);
      if (wasEmpty) {
        startListening();
      }
    },
    removeEventListener(_type: 'visibilitychange', listener: () => void) {
      listeners.delete(listener);
      if (listeners.size === 0) {
        stopListening();
      }
    },
  };
}

export interface VideoVisibilityPolicyOptions {
  readonly now?: () => number;
  readonly timers?: VisibilityTimersLike;
  readonly visibilitySource?: VisibilitySourceLike;
  readonly suppressionDelayMs?: number;
  readonly onSubscriptionChange?: (
    id: string,
    subscribed: boolean,
    source: RemotePublicationSource,
  ) => void;
}

export interface VideoVisibilityState {
  readonly hidden: boolean;
  readonly videoSuppressed: boolean;
  readonly subscribedIds: readonly string[];
  readonly disposed: boolean;
}

/** Pure subscription gate: eligible audio stays subscribed; video requires visible and unsuppressed. */
export function shouldSubscribeRemotePublication(
  publication: {
    readonly source: RemotePublicationSource;
    readonly eligible: boolean;
    readonly visible?: boolean;
  },
  videoSuppressed: boolean,
): boolean {
  if (!publication.eligible) return false;
  if (publication.source === 'audio') return true;
  return Boolean(publication.visible) && !videoSuppressed;
}

interface TrackedPublication {
  readonly id: string;
  source: RemotePublicationSource;
  eligible: boolean;
  visible: boolean;
  subscribed: boolean;
}

const DEFAULT_TIMERS: VisibilityTimersLike = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Tracks remote publication subscription states across tab-visibility changes.
 * Suppresses remote camera and screen video only after strictly > thresholdMs continuous hidden time.
 */
export function createVideoVisibilityPolicy(options: VideoVisibilityPolicyOptions = {}) {
  const now = options.now ?? (() => Date.now());
  const timers = options.timers ?? DEFAULT_TIMERS;
  const thresholdMs = options.suppressionDelayMs ?? DEFAULT_HIDDEN_VIDEO_SUPPRESSION_MS;
  const visibilitySource = options.visibilitySource;
  const onSubscriptionChange = options.onSubscriptionChange;

  const publications = new Map<string, TrackedPublication>();

  let hidden = false;
  let videoSuppressed = false;
  let disposed = false;
  let hiddenSinceMs: number | null = null;
  let timerHandle: unknown = null;

  function clearSuppressionTimer(): void {
    if (timerHandle !== null) {
      timers.clearTimeout(timerHandle);
      timerHandle = null;
    }
  }

  function applyEntrySubscription(entry: TrackedPublication): void {
    const nextSubscribed = shouldSubscribeRemotePublication(entry, videoSuppressed);
    if (entry.subscribed !== nextSubscribed) {
      entry.subscribed = nextSubscribed;
      onSubscriptionChange?.(entry.id, nextSubscribed, entry.source);
    }
  }

  function reconcileAll(): void {
    for (const entry of publications.values()) {
      applyEntrySubscription(entry);
    }
  }

  function reconcileElapsedSuppression(): {
    suppressedNow: boolean;
    elapsedMs: number | null;
  } {
    if (disposed || !hidden || hiddenSinceMs === null || videoSuppressed) {
      return { suppressedNow: false, elapsedMs: null };
    }
    const elapsedMs = now() - hiddenSinceMs;
    if (elapsedMs <= thresholdMs) {
      return { suppressedNow: false, elapsedMs };
    }
    clearSuppressionTimer();
    videoSuppressed = true;
    reconcileAll();
    return { suppressedNow: true, elapsedMs };
  }

  function scheduleRemainingTimer(delayMs: number): void {
    clearSuppressionTimer();
    timerHandle = timers.setTimeout(() => {
      timerHandle = null;
      if (disposed || !hidden || hiddenSinceMs === null || videoSuppressed) return;
      const { suppressedNow, elapsedMs } = reconcileElapsedSuppression();
      if (!suppressedNow && elapsedMs !== null) {
        scheduleRemainingTimer(thresholdMs + 1 - elapsedMs);
      }
    }, delayMs);
  }

  function setHidden(nextHidden: boolean): void {
    if (disposed || nextHidden === hidden) return;
    hidden = nextHidden;

    if (hidden) {
      hiddenSinceMs = now();
      scheduleRemainingTimer(thresholdMs + 1);
      return;
    }

    clearSuppressionTimer();
    hiddenSinceMs = null;
    if (videoSuppressed) {
      videoSuppressed = false;
      reconcileAll();
    }
  }

  const onVisibilityChange = () => {
    if (disposed || !visibilitySource) return;
    setHidden(visibilitySource.hidden);
  };

  if (visibilitySource) {
    visibilitySource.addEventListener('visibilitychange', onVisibilityChange);
    if (visibilitySource.hidden) {
      setHidden(true);
    }
  }

  function updateEntry(entry: TrackedPublication): void {
    if (reconcileElapsedSuppression().suppressedNow) {
      return;
    }
    applyEntrySubscription(entry);
  }

  return {
    getState(): VideoVisibilityState {
      const subscribedIds: string[] = [];
      for (const entry of publications.values()) {
        if (entry.subscribed) {
          subscribedIds.push(entry.id);
        }
      }
      return {
        hidden,
        videoSuppressed,
        subscribedIds,
        disposed,
      };
    },

    setHidden,

    upsertPublication(input: RemotePublicationInput): void {
      if (disposed) return;
      const visible = input.visible ?? false;
      const existing = publications.get(input.id);
      if (existing) {
        if (
          existing.source === input.source &&
          existing.eligible === input.eligible &&
          existing.visible === visible
        ) {
          reconcileElapsedSuppression();
          return;
        }
        existing.source = input.source;
        existing.eligible = input.eligible;
        existing.visible = visible;
        updateEntry(existing);
        return;
      }

      const entry: TrackedPublication = {
        id: input.id,
        source: input.source,
        eligible: input.eligible,
        visible,
        subscribed: false,
      };
      publications.set(input.id, entry);
      updateEntry(entry);
    },

    removePublication(id: string): void {
      if (disposed) return;
      publications.delete(id);
    },

    setPublicationEligibility(id: string, eligible: boolean): void {
      if (disposed) return;
      const entry = publications.get(id);
      if (!entry || entry.eligible === eligible) {
        reconcileElapsedSuppression();
        return;
      }
      entry.eligible = eligible;
      updateEntry(entry);
    },

    setPublicationVisibility(id: string, visible: boolean): void {
      if (disposed) return;
      const entry = publications.get(id);
      if (!entry || entry.visible === visible) {
        reconcileElapsedSuppression();
        return;
      }
      entry.visible = visible;
      updateEntry(entry);
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      clearSuppressionTimer();
      visibilitySource?.removeEventListener('visibilitychange', onVisibilityChange);
      publications.clear();
      hiddenSinceMs = null;
      videoSuppressed = false;
    },
  };
}
