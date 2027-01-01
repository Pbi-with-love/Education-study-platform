import { expect, test, vi } from 'vitest';
import { createHall } from '../../src/main/hall.ts';
import type { RoomSocket } from '../../src/platform/socket.ts';

test('a burst of table changes sends each subscribed tab one current watermark', async () => {
  vi.useFakeTimers();
  try {
    const hall = createHall('epoch', Date.now);
    const socket = (id: string) => {
      const emit = vi.fn();
      const tab = { connected: true, data: { user: { id } }, emit } as unknown as RoomSocket;
      hall.subscribe(tab, ['tables']);
      return { tab, emit };
    };
    const first = socket('viewer'), other = socket('other');
    hall.invalidateTables();
    const late = socket('late');
    hall.invalidateTables();
    hall.invalidateTables();
    const after = socket('after');
    const revision = hall.projectionStamp('tables', 'viewer').revision;

    await vi.runAllTimersAsync();
    for (const { emit } of [first, other, late]) {
      expect(emit).toHaveBeenCalledExactlyOnceWith('hall:invalidate', { epoch: 'epoch', scope: 'tables', revision });
    }
    expect(after.emit).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test('a tab that subscribes again before the flush gets its pending tables signal first', async () => {
  vi.useFakeTimers();
  try {
    const hall = createHall('epoch', Date.now);
    const emit = vi.fn();
    const tab = { connected: true, data: { user: { id: 'viewer' } }, emit } as unknown as RoomSocket;
    hall.subscribe(tab, ['tables']);
    hall.invalidateTables();
    hall.subscribe(tab, ['tables', 'friends']);
    const revision = hall.projectionStamp('tables', 'viewer').revision;
    expect(emit).toHaveBeenCalledExactlyOnceWith('hall:invalidate', { epoch: 'epoch', scope: 'tables', revision });

    await vi.runAllTimersAsync();
    expect(emit).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});
