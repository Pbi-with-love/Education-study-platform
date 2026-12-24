import { test, expect } from 'vitest';
import { canJoin, canSend } from '../../src/modules/rooms/policy.ts';
import { canChat } from '../../src/modules/discussion/policy.ts';

test('join requires an active room and membership', () => {
  expect(canJoin(undefined, 'active')).toBe('ROOM_NOT_FOUND');
  expect(canJoin('paused', 'active')).toBe('ROOM_CLOSED');
  expect(canJoin('active', undefined)).toBe('NOT_A_MEMBER');
  expect(canJoin('active', 'left')).toBe('NOT_A_MEMBER');
  expect(canJoin('active', 'active')).toBeNull();
});
test('viewer, member and host permissions are independent of chat phase', () => {
  for (const isHost of [true, false])
    for (const isLurker of [true, false]) {
      const role = { isHost, isLurker };
      expect(canSend('viewer', role)).toBeNull();
      expect(canSend('member', role)).toBe(isLurker ? 'READ_ONLY' : null);
      expect(canSend('host', role)).toBe(isHost ? null : 'NOT_HOST');
    }
  expect(canChat('PROBLEM')).toBe('CHAT_LOCKED');
  expect(canChat('DISCUSSION')).toBeNull();
  expect(canChat('SOLUTION')).toBeNull();
});
