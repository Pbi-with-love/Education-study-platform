import { test, expect } from 'vitest';
import { canSend } from '../../src/modules/rooms/policies/policy.ts';
import { canChat } from '../../src/modules/discussion/policies/policy.ts';

test('viewer, member and host permissions are independent of chat phase', () => {
  for (const isHost of [true, false])
    for (const isLurker of [true, false]) {
      const role = { isHost, isLurker };
      expect(canSend('viewer', role)).toBeNull();
      expect(canSend('member', role)).toBe(isLurker ? 'READ_ONLY' : null);
      for (const isController of [true, false])
        expect(canSend('controller', { ...role, isController })).toBe(isController ? null : 'NOT_CONTROLLER');
      expect(canSend('host', role)).toBe(isHost ? null : 'NOT_HOST');
    }
  expect(canChat({ phase: 'PROBLEM', onBreak: false })).toBe('CHAT_LOCKED');
  expect(canChat({ phase: 'DISCUSSION', onBreak: false })).toBeNull();
  expect(canChat({ phase: 'SOLUTION', onBreak: false })).toBeNull();
});
