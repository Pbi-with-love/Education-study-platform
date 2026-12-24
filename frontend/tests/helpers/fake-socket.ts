import { vi } from 'vitest';

type Listener = (...args: unknown[]) => void;
type AckCallback = (...args: unknown[]) => void;

export interface EmittedEvent {
  event: string;
  args: unknown[];
}

export interface PendingAck {
  event: string;
  payload: unknown;
  ack: AckCallback;
  withTimeout: boolean;
}

export class FakeSocket {
  id = 'fake-socket-id';
  connected = false;
  active = true;
  connectMode: 'auto' | 'manual' = 'auto';
  auth: Record<string, unknown> = {};
  emitted: EmittedEvent[] = [];
  pendingAcks: PendingAck[] = [];
  io = {
    on: vi.fn(),
    off: vi.fn(),
  };

  private listeners = new Map<string, Set<Listener>>();

  connect = vi.fn(() => {
    if (this.connected) {
      return this;
    }
    this.active = true;
    if (this.connectMode === 'auto') {
      this.connected = true;
      this.trigger('connect');
    }
    return this;
  });

  disconnect = vi.fn(() => {
    const wasConnected = this.connected;
    this.connected = false;
    this.active = false;
    if (wasConnected) {
      this.trigger('disconnect', 'io client disconnect');
    }
    return this;
  });

  on = vi.fn((event: string, listener: Listener) => {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(listener);
    return this;
  });

  once = vi.fn((event: string, listener: Listener) => {
    const wrapper: Listener = (...args: unknown[]) => {
      this.off(event, wrapper);
      listener(...args);
    };
    this.on(event, wrapper);
    return this;
  });

  off = vi.fn((event: string, listener?: Listener) => {
    if (!listener) {
      this.listeners.delete(event);
    } else {
      this.listeners.get(event)?.delete(listener);
    }
    return this;
  });

  private recordEmit(event: string, args: unknown[], withTimeout: boolean) {
    const last = args[args.length - 1];
    if (typeof last === 'function') {
      const nonFnArgs = args.slice(0, -1);
      this.emitted.push({ event, args: nonFnArgs });
      this.pendingAcks.push({
        event,
        payload: nonFnArgs[0],
        ack: last as AckCallback,
        withTimeout,
      });
    } else {
      this.emitted.push({ event, args });
    }
    return this;
  }

  emit = vi.fn((event: string, ...args: unknown[]) => {
    return this.recordEmit(event, args, false);
  });

  timeout = vi.fn((_ms: number) => ({
    emit: (event: string, ...args: unknown[]) => {
      return this.recordEmit(event, args, true);
    },
  }));

  answerAck(event: string, result: unknown): boolean {
    const idx = this.pendingAcks.findIndex((p) => p.event === event);
    if (idx < 0) return false;
    const [entry] = this.pendingAcks.splice(idx, 1);
    if (entry.withTimeout) {
      entry.ack(null, result);
    } else {
      entry.ack(result);
    }
    return true;
  }

  answerLastAck(event: string, result: unknown): boolean {
    for (let i = this.pendingAcks.length - 1; i >= 0; i--) {
      if (this.pendingAcks[i].event === event) {
        const [entry] = this.pendingAcks.splice(i, 1);
        if (entry.withTimeout) {
          entry.ack(null, result);
        } else {
          entry.ack(result);
        }
        return true;
      }
    }
    return false;
  }

  answerJoin(snapshot: unknown): boolean {
    return this.answerLastAck('room:join', { ok: true, data: snapshot });
  }

  trigger(event: string, ...args: unknown[]) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of [...set]) {
      listener(...args);
    }
  }

  listenerCount(event: string): number {
    return this.listeners.get(event)?.size ?? 0;
  }

  totalListenerCount(): number {
    let count = 0;
    for (const set of this.listeners.values()) {
      count += set.size;
    }
    return count;
  }

  reset() {
    this.id = 'fake-socket-id';
    this.connected = false;
    this.active = true;
    this.connectMode = 'auto';
    this.auth = {};
    this.emitted = [];
    this.pendingAcks = [];
    this.listeners.clear();
    this.connect.mockClear();
    this.disconnect.mockClear();
    this.on.mockClear();
    this.once.mockClear();
    this.off.mockClear();
    this.emit.mockClear();
    this.timeout.mockClear();
    this.io.on.mockClear();
    this.io.off.mockClear();
  }
}

export function createFakeSocket() {
  return new FakeSocket();
}
