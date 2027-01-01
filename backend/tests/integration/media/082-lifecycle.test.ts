import { expect, test } from 'vitest';
import { canEnableMedia, runMediaLifecycle } from '../../helpers/media/media-lifecycle.ts';
import type { MediaGrant } from '../../helpers/media/media-lifecycle.ts';

const current: MediaGrant = {
  identity: 'fixture-caller',
  grantId: 'grant-1',
  tab: 'tab-1',
  instance: 'participant-1',
  session: 'session-1',
  role: 'seated',
  accessRevision: 1,
  epoch: 1,
};

test.each(['seated', 'watch'] as const)('current %s grant permits subscription', (role) => {
  const grant = { ...current, role };
  expect(canEnableMedia(grant, { ...grant })).toBe(true);
});

test.each([
  { identity: 'other' },
  { grantId: 'other' },
  { tab: 'other' },
  { instance: 'other' },
  { session: 'other' },
  { role: 'watch' },
  { accessRevision: 2 },
  { epoch: 2 },
] satisfies Partial<MediaGrant>[])('changed grant field %j prevents enablement', (change) => {
  expect(canEnableMedia(current, { ...current, ...change })).toBe(false);
});

test('missing, cancelled, or inspection grants cannot enable media', () => {
  expect(canEnableMedia(undefined, current)).toBe(false);
  expect(canEnableMedia({ ...current, cancelled: true }, current)).toBe(false);
  const inspection = { ...current, role: 'inspection' as const };
  expect(canEnableMedia(inspection, inspection)).toBe(false);
});

test('trusted callers start denied and only current grants activate media before server removal', async () => {
  const result = await runMediaLifecycle();
  const denied = { canSubscribe: false, canPublish: false, canPublishData: false };
  const subscriber = { ...denied, canSubscribe: true };

  expect(result.initial).toEqual({
    publisher: denied, seated: denied, cancelled: denied, stale: denied,
    'kick-seat': denied, 'ban-seat': denied, watch: denied,
  });
  expect(result.afterGrant).toEqual(subscriber);
  expect(result.control.microphone.bytes).toBeGreaterThan(0);
  expect(result.control.camera.colors.length).toBeGreaterThan(1);
  expect(result.control.screen.colors.length).toBeGreaterThan(1);
  expect(result.rejected).toEqual({ cancelled: denied, stale: denied });
  expect(result.subscriptionUpdates).toEqual(['publisher', 'seated', 'kick-seat', 'ban-seat', 'watch']);

  expect(result.removals.map(({ action }) => action)).toEqual(['kick', 'ban', 'preview lock']);
  for (const removal of result.removals) {
    expect(removal.permissionBefore).toEqual(subscriber);
    expect(removal.receivedBytes).toBeGreaterThan(0);
    expect(removal.disconnect).toBe('PARTICIPANT_REMOVED');
    expect(removal.presentAfter).toBe(false);
    expect(removal.registryAuthorizedAfter).toBe(false);
    expect(removal.controlBytesAfter).toBeGreaterThan(removal.controlBytesBefore);
  }
}, 60000);
