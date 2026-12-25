import { expect, test } from 'vitest';
import { groupTiles } from '../../src/modules/sessions/policies/tiles.ts';

test('newest visible tab wins, viewers count once and unseen stays are private', () => {
  const profile = { username: 'name', displayName: 'Ada', avatarUrl: 'url', headline: 'hi', level: 2 };
  const tab = { ...profile, userId: 'u', socketId: 'one', status: 'coding' as const,
    isMicOn: true, isCameraOn: true, isScreenSharing: true };
  const newest = { ...tab, socketId: 'two', isMicOn: false };
  const result = groupTiles([
    tab, newest, { userId: 'u' }, { userId: 'viewer' }, { userId: 'viewer' },
  ], [
    { ...profile, userId: 'away', seen: true },
    { ...profile, userId: 'http', seen: false },
  ], new Map([['u', 'host'], ['away', 'moderator']]));
  expect(result.viewerCount).toBe(1);
  expect(result.participants).toHaveLength(2);
  expect(result.participants).toContainEqual({ ...newest, role: 'host', connected: true });
  expect(result.participants).toContainEqual({ ...profile, userId: 'away', role: 'moderator',
    status: 'reading', connected: false, socketId: null,
    isMicOn: false, isCameraOn: false, isScreenSharing: false });
});
