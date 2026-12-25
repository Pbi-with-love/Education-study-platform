import { expect, test } from 'vitest';
import * as policy from '../../src/modules/rooms/policies/policy.ts';

const room = { status: 'active', host_user_id: 'host' };
const callers = [
  { userId: 'host' },
  { userId: 'mod', role: 'moderator', memberStatus: 'active' },
  { userId: 'member', role: 'member', memberStatus: 'active' },
  { userId: 'removed', role: 'moderator', memberStatus: 'left' },
  { userId: 'outsider' },
];
type Check = (input: typeof room | undefined, caller: object, command: string, target: string) => unknown;
const check = (policy as { canManage?: Check }).canManage;

for (const caller of callers) {
  test.each(['role', 'kick', 'ban', 'unban'])('%s by ' + caller.userId, (command) => {
    const host = caller.userId === 'host';
    const denied = command === 'role' && !host ? 'NOT_HOST'
      : !host && caller.userId !== 'mod' ? 'NOT_MODERATOR' : null;
    expect(check?.(undefined, caller, command, caller.userId)).toBe('ROOM_NOT_FOUND');
    expect(check?.({ ...room, status: 'paused' }, caller, command, caller.userId)).toBe('ROOM_CLOSED');
    for (const target of ['otherMember', 'otherModerator', 'host', caller.userId]) {
      const invalid = target === 'host' || target === caller.userId;
      expect(check?.(room, caller, command, target)).toBe(denied ?? (invalid ? 'INVALID_TARGET' : null));
    }
  });
}
