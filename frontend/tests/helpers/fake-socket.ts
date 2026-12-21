import { vi } from 'vitest';

type Listener = (...args: unknown[]) => void;

export interface EmittedEvent {
  event: string;
  args: unknown[];
}

export class FakeSocket {
  id = 'fake-socket-id';
  connected = false;
  auth: Record<string, unknown> = {};
  emitted: EmittedEvent[] = [];

  private listeners = new Map<string, Set<Listener>>();

  connect = vi.fn(() => {
    this.connected = true;
    return this;
  });

  disconnect = vi.fn(() => {
    this.connected = false;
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

  emit = vi.fn((event: string, ...args: unknown[]) => {
    this.emitted.push({ event, args });
    return this;
  });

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
    this.connected = false;
    this.auth = {};
    this.emitted = [];
    this.listeners.clear();
    this.connect.mockClear();
    this.disconnect.mockClear();
    this.on.mockClear();
    this.once.mockClear();
    this.off.mockClear();
    this.emit.mockClear();
  }
}

export function createFakeSocket() {
  return new FakeSocket();
}
