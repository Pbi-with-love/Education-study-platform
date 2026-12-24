import { expect, test, vi } from 'vitest';
import { createEmitToUsers, type RoomServer } from '../../src/platform/socket.ts';

// Socket.IO reads an empty list of rooms as "everybody".
test('emitting to no one emits to no one', () => {
  const emit = vi.fn(), to = vi.fn(() => ({ emit }));
  const send = createEmitToUsers({ to, emit } as unknown as RoomServer);
  send([], 'group:changed', { groupId: 'g' });
  expect(to).not.toHaveBeenCalled();
  expect(emit).not.toHaveBeenCalled();
  send(['a', 'b'], 'group:changed', { groupId: 'g' });
  expect(to).toHaveBeenCalledWith(['user:a', 'user:b']);
  expect(emit).toHaveBeenCalledWith('group:changed', { groupId: 'g' });
});
