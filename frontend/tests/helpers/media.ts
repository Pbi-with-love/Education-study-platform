import { vi } from 'vitest';

export interface FakeTrack {
  kind: 'audio' | 'video';
  enabled: boolean;
  readyState: 'live' | 'ended';
  stop: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
}

export function makeTrack(kind: 'audio' | 'video'): FakeTrack {
  const track: FakeTrack = {
    kind,
    enabled: true,
    readyState: 'live',
    stop: vi.fn(() => {
      track.readyState = 'ended';
    }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  return track;
}

export function makeStream(tracks: FakeTrack[]): MediaStream {
  return new MediaStream(tracks as unknown as MediaStreamTrack[]);
}

/**
 * getUserMedia under the test's control. By default it grants the asked kinds at once;
 * with `hold`, each request waits until the test calls `grant` or `deny`.
 */
export function mockMedia({ hold = false } = {}) {
  const original = navigator.mediaDevices.getUserMedia;
  const tracks: FakeTrack[] = [];
  const pending: { grant: () => void; deny: (name?: string) => void }[] = [];
  const getUserMedia = vi.fn((constraints?: MediaStreamConstraints) => {
    const kinds = (['audio', 'video'] as const).filter((kind) => Boolean(constraints?.[kind]));
    const made = kinds.map(makeTrack);
    return new Promise<MediaStream>((resolve, reject) => {
      const grant = () => {
        tracks.push(...made);
        resolve(makeStream(made));
      };
      if (!hold) grant();
      else {
        pending.push({
          grant,
          deny: (name = 'NotAllowedError') => reject(new DOMException('no', name)),
        });
      }
    });
  });
  navigator.mediaDevices.getUserMedia = getUserMedia;

  return {
    getUserMedia,
    tracks,
    pending,
    restore() {
      navigator.mediaDevices.getUserMedia = original;
    },
  };
}
