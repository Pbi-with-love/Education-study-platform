import { expect, test } from 'vitest';
import {
  runCancelledGrant, runRemovalReplay, runRotationReplay, runScreenRoomDenial,
} from '../../helpers/media/replay-proof.ts';

test('a refreshed credential is admitted with media again when the caller is only removed', async () => {
  const unguarded = await runRemovalReplay(null);
  const guarded = await runRemovalReplay(150);
  console.info('Strategy A replay evidence', JSON.stringify({ unguarded, guarded }));
  // This recorded exposure is why removal alone is not the revocation strategy.
  expect(unguarded['after removal, refreshed']).toMatchObject({ admitted: true, published: [] });
  expect(unguarded['after removal, refreshed'].bytes).toBeGreaterThan(0);
  expect(unguarded['after removal, original']).toMatchObject({ admitted: true, bytes: 0, published: [] });
}, 60000);

test.each(['kick', 'ban', 'preview lock'] as const)('room rotation contains every replay after %s', async (action) => {
  const result = await runRotationReplay(action);
  console.info('Strategy B replay evidence', JSON.stringify({ action, ...result }));
  const rooms = action === 'preview lock' ? 1 : 2;
  // Original and refreshed, each racing, between rooms, after, and naming the fresh room.
  expect(Object.keys(result.attempts)).toHaveLength(rooms * 2 * 4);
  for (const [name, attempt] of Object.entries(result.attempts)) {
    expect(attempt, name).toMatchObject({
      admitted: false, bytes: 0, uncountedReceivers: 0, subscriptions: 0, published: [],
    });
    expect(attempt.refusal, name).toBeTruthy();
  }
  expect(result.retired).toHaveLength(rooms);
  for (const caller of result.retired) {
    expect(caller).toMatchObject({ bytesAfterRetirement: 0, state: 'disconnected' });
    expect(caller.disconnectMs, 'deleteRoom answer to disconnect').toBeLessThan(1000);
  }
  expect(result.validCredentials).toBe(rooms * 2);
  expect(result.oldRoomsListed).toBe(0);
  expect(result.members).toEqual([['control', 'publisher'], ['control', 'publisher']]);
  expect(result.observed).toEqual([{ tracks: [], data: ['publisher'] }, { tracks: [], data: [] }]);
  for (const bytes of result.controlProgress) expect(bytes).toBeGreaterThan(0);
}, 90000);

test('Watch cannot enter the screen room or receive its track', async () => {
  const result = await runScreenRoomDenial(page => page.evaluate(() => {
    const sample = window.sampleWatchProof;
    window.sampleWatchProof = async () => {
      window.sampleWatchProof = sample;
      const evidence = await sample();
      // Model a native sample that cannot yet prove absence while preserving any observed screen media.
      if (evidence.screen.bytes !== 0 || evidence.screen.frames !== 0) return evidence;
      return { ...evidence, screen: { ...evidence.screen, bytes: null, frames: null } };
    };
  }));
  console.info('Screen room denial evidence', JSON.stringify(result));
  expect(Object.keys(result.attempts)).toHaveLength(6);
  for (const [name, attempt] of Object.entries(result.attempts)) {
    expect(attempt.published, name).toEqual([]);
    expect(attempt.screen.subscriptions, name).toBe(0);
    if (name.startsWith('forged')) {
      expect(attempt, name).toMatchObject({ admitted: false, bytes: 0, uncountedReceivers: 0 });
    } else if (attempt.admitted) {
      expect(attempt.room, name).toBe(result.avRoom);
    }
    if (name.startsWith('refreshed') && attempt.admitted) {
      expect(attempt.screen, name).toEqual({ bytes: 0, frames: 0, subscriptions: 0 });
    }
  }
  expect(result.screenMembers).toEqual(['publisher', 'seated']);
  expect(result.foreign).toEqual({ tracks: [], data: [] });
  expect(result.seatedProgress).toBeGreaterThan(0);
}, 60000);

test('a grant cancelled during UpdateParticipant delivers nothing when cancellation removes the caller or room', async () => {
  const compensated = {
    'recheck 0 ms': await runCancelledGrant('compensate', 0, 5),
    'recheck 300 ms': await runCancelledGrant('compensate', 300, 3),
  };
  const removed = [
    ...await runCancelledGrant('remove on cancel', 0, 3), ...await runCancelledGrant('remove on cancel', 300, 5),
    ...await runCancelledGrant('retire room on cancel', 300, 3),
  ];
  console.info('Cancelled grant evidence', JSON.stringify({ compensated, removed }));
  // Undoing the grant after the recheck leaves a real window, so it is not a safe order on its own.
  expect(compensated['recheck 300 ms'].some(({ bytes }) => bytes > 0)).toBe(true);
  for (const trial of removed) expect(trial).toEqual({ bytes: 0, uncounted: 0, canSubscribe: false, present: false });
}, 90000);
