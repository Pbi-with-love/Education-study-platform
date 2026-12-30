import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken } from '../../src/lib/http';
import { restoreSession } from '../../src/services/authService';

describe('Spec 022 Review Round 3', () => {
  afterEach(() => {
    vi.useRealTimers();
    setAccessToken(null);
  });

  it('2. restoreSession: page-load refresh aborts before 10 s (below the server 10 s grace)', async () => {
    vi.useFakeTimers();
    const originalFetch = globalThis.fetch;

    let abortedSignal: AbortSignal | undefined;
    globalThis.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      abortedSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.');
          err.name = 'AbortError';
          reject(err);
        });
      });
    }) as typeof fetch;

    try {
      const p = restoreSession();
      const settled = p.then(
        () => ({ ok: true as const }),
        (err: Error) => ({ ok: false as const, err }),
      );

      // Must abort before 10 s (at 9 s)
      await vi.advanceTimersByTimeAsync(9_500);
      const outcome = await settled;

      expect(abortedSignal?.aborted).toBe(true);
      expect(outcome.ok).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
