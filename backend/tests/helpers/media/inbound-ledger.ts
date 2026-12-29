export interface InboundSample {
  id: string;
  bytes?: number;
  frames?: number;
  energy?: number;
}

export function createInboundLedger() {
  type Counters = Record<'bytes' | 'frames' | 'energy', number | null>;
  const receivers = new Map<string, { streams: Map<string, Counters>; latest: Counters }>();
  const unknown = (): Counters => ({ bytes: null, frames: null, energy: null });
  const metrics = ['bytes', 'frames', 'energy'] as const;
  return {
    sample(receiver: string, kind: 'audio' | 'video', reports: InboundSample[]) {
      let state = receivers.get(receiver);
      if (!state) {
        state = { streams: new Map(), latest: unknown() };
        receivers.set(receiver, state);
      }
      const latest: Counters = { bytes: 0, frames: 0, energy: 0 };
      for (const report of reports) {
        const previous = state.streams.get(report.id) ?? unknown();
        const counters = {
          bytes: report.bytes, frames: kind === 'audio' ? 0 : report.frames,
          energy: kind === 'video' ? 0 : report.energy,
        };
        for (const metric of metrics) {
          const value = counters[metric];
          if (value === undefined || !Number.isFinite(value) || value < 0) {
            latest[metric] = null;
          } else {
            // One cumulative high-water mark per native stream, including streams no longer present.
            previous[metric] = Math.max(previous[metric] ?? 0, value);
          }
        }
        state.streams.set(report.id, previous);
      }
      for (const metric of metrics) {
        const counters = [...state.streams.values()].map((stream) => stream[metric]);
        latest[metric] = reports.length && latest[metric] !== null && counters.every((value) => value !== null)
          ? counters.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
      }
      state.latest = latest;
    },
    read(receiver: string) {
      return receivers.get(receiver)?.latest ?? unknown();
    },
  };
}
