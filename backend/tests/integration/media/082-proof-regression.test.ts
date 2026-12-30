import { expect, test } from 'vitest';
import { createInboundLedger } from '../../helpers/media/inbound-ledger.ts';
import { bindMediaGrant, completeMediaGrant } from '../../helpers/media/media-lifecycle.ts';
import type { MediaGrant } from '../../helpers/media/media-lifecycle.ts';
import { hasFreshMedia, isSameSdkReconnect } from '../../helpers/media/server-routing.ts';

test('missing inbound media is unknown even after a valid sample', () => {
  const ledger = createInboundLedger();
  ledger.sample('video', 'video', []);
  expect(ledger.read('video')).toMatchObject({ bytes: null, frames: null });
  ledger.sample('video', 'video', [{ id: 'a', bytes: 42, frames: 3 }]);
  expect(ledger.read('video')).toMatchObject({ bytes: 42, frames: 3 });
  ledger.sample('video', 'video', [{ id: 'a', frames: 4 }]);
  expect(ledger.read('video')).toMatchObject({ bytes: null, frames: 4 });
  ledger.sample('video', 'video', [{ id: 'a', bytes: 45, frames: 5 }]);
  expect(ledger.read('video')).toMatchObject({ bytes: 45, frames: 5 });
});

test('inbound counters retain short-lived streams and sum distinct stream deltas once', () => {
  const ledger = createInboundLedger();
  ledger.sample('video', 'video', [
    { id: 'a', bytes: 10, frames: 1 }, { id: 'short', bytes: 6, frames: 2 },
  ]);
  ledger.sample('video', 'video', [{ id: 'a', bytes: 15, frames: 2 }]);
  ledger.sample('video', 'video', [{ id: 'a', bytes: 15, frames: 2 }]);
  ledger.sample('replacement', 'video', [{ id: 'a', bytes: 4, frames: 1 }]);
  expect(ledger.read('video')).toMatchObject({ bytes: 21, frames: 4 });
  expect(ledger.read('replacement')).toMatchObject({ bytes: 4, frames: 1 });
});

test('ordinary routing phases require fresh bytes on both tracks and fresh video frames', () => {
  const first = { audioBytes: 10, videoBytes: 20, videoFrames: 2 };
  const progressed = { audioBytes: 11, videoBytes: 21, videoFrames: 3 };
  expect(hasFreshMedia(first, progressed)).toBe(true);
  expect(hasFreshMedia(first, first)).toBe(false);
  expect(hasFreshMedia(first, { ...progressed, audioBytes: null })).toBe(false);
  expect(hasFreshMedia(first, { ...progressed, videoBytes: 20 })).toBe(false);
  expect(hasFreshMedia(first, { ...progressed, videoFrames: 2 })).toBe(false);
});

test('SDK reconnect proof requires the same instance and both SDK events in order', () => {
  expect(isSameSdkReconnect('sid', 'sid', ['signalReconnecting', 'reconnected'])).toBe(true);
  expect(isSameSdkReconnect('sid', 'sid', ['reconnecting', 'reconnected'])).toBe(true);
  expect(isSameSdkReconnect('sid', 'new-sid', ['reconnecting', 'reconnected'])).toBe(false);
  expect(isSameSdkReconnect('sid', 'sid', ['reconnected', 'reconnecting'])).toBe(false);
  expect(isSameSdkReconnect('sid', 'sid', ['reconnected'])).toBe(false);
});

const issued: MediaGrant = {
  identity: 'fixture', grantId: 'approved', instance: '', tab: 'tab', session: 'session',
  role: 'watch', epoch: 1, accessRevision: 1,
};

test('the pre-existing authorized role and grant bind only to a matching SFU participant', () => {
  const participant = { identity: issued.identity, sid: 'server-instance' };
  expect(bindMediaGrant(issued, { ...issued }, participant)).toEqual({ ...issued, instance: participant.sid });
  expect(bindMediaGrant(undefined, issued, participant)).toBeUndefined();
  expect(bindMediaGrant(issued, { ...issued, role: 'seated' }, participant)).toBeUndefined();
  expect(bindMediaGrant(issued, issued, { ...participant, identity: 'other' })).toBeUndefined();
  expect(bindMediaGrant(issued, issued, { ...participant, sid: '' })).toBeUndefined();
  expect(bindMediaGrant({ ...issued, instance: 'prior' }, issued, participant)).toBeUndefined();
});

test('a late cancellation compensates the completed permission change', async () => {
  const started = Promise.withResolvers<void>();
  const completion = Promise.withResolvers<void>();
  let current = true;
  const steps: string[] = [];
  const attempt = completeMediaGrant(
    () => current,
    async () => { started.resolve(); await completion.promise; steps.push('enabled'); },
    async () => { steps.push('compensated'); },
  );
  expect(completeMediaGrant).toBeTypeOf('function');
  await Promise.race([started.promise, attempt]);
  current = false;
  completion.resolve();
  await expect(attempt).resolves.toBe(false);
  expect(steps).toEqual(['enabled', 'compensated']);
  await expect(completeMediaGrant(() => current, async () => { steps.push('second enable'); },
    async () => { steps.push('second compensation'); })).resolves.toBe(false);
  expect(steps).toEqual(['enabled', 'compensated']);
});
