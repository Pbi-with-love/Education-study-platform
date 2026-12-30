import { expect, test } from 'vitest';
import { applySourceCommand, expireSourceSlots } from '../../src/modules/media/policies/source-slots.ts';
import type { Source, SourceCommand, SourceSlots } from '../../src/modules/media/policies/source-slots.ts';

const empty: SourceSlots = Object.freeze({
  sessionId: 'session-one', epoch: 7, revision: 0, reservations: Object.freeze([]),
});
const start = 10_000;

function request(holderId: string, source: Source, nowMs = start) {
  return {
    sessionId: empty.sessionId, epoch: empty.epoch, role: 'seated' as const,
    holderId, grantId: `grant-${holderId}`, source, nowMs,
  };
}

function reserve(state: SourceSlots, holderId: string, source: Source, nowMs = start) {
  return applySourceCommand(state, { ...request(holderId, source, nowMs), action: 'reserve' });
}

function update(state: SourceSlots, holderId: string, source: Source,
  action: Exclude<SourceCommand['action'], 'reserve'>, revision: number, nowMs = start) {
  return applySourceCommand(state, { ...request(holderId, source, nowMs), action, revision });
}

function held(state: SourceSlots, holder: string, source: Source) {
  return state.reservations.find((slot) => slot.holderId === holder && slot.source === source)!;
}

test.each([['fourth-a', 'fourth-b'], ['fourth-b', 'fourth-a']])(
  'the fourth camera belongs to %s when it arrives before %s', (first, second) => {
    const three = ['a', 'b', 'c'].reduce((state, holder) => reserve(state, holder, 'camera').state, empty);
    const accepted = reserve(three, first, 'camera');
    expect(accepted.decision).toEqual({ status: 'pending', revision: 4 });
    expect(accepted.state.reservations).toHaveLength(4);
    expect(reserve(accepted.state, second, 'camera')).toEqual({
      state: accepted.state, decision: { status: 'rejected', code: 'SOURCE_FULL' },
    });
    expect(three.reservations).toHaveLength(3);
  },
);

test.each([['first', 'second'], ['second', 'first']])(
  'the only screen belongs to %s when it arrives before %s', (first, second) => {
    const pending = reserve(empty, first, 'screen_share');
    expect(pending.decision).toEqual({ status: 'pending', revision: 1 });
    expect(reserve(pending.state, second, 'screen_share').decision)
      .toEqual({ status: 'rejected', code: 'SOURCE_FULL' });
  },
);

test('camera, screen and microphone capacities are independent', () => {
  const fullCameras = ['a', 'b', 'c', 'd'].reduce((state, holder) => reserve(state, holder, 'camera').state, empty);
  const screen = reserve(fullCameras, 'd', 'screen_share');
  expect(screen.decision.status).toBe('pending');
  const microphones = ['a', 'b', 'c', 'd', 'e', 'f'].reduce((state, holder) => {
    const result = reserve(state, holder, 'microphone');
    expect(result.decision.status).toBe('pending');
    return result.state;
  }, screen.state);
  expect(microphones.reservations).toHaveLength(11);
  expect(reserve(microphones, 'z', 'camera').decision).toMatchObject({ code: 'SOURCE_FULL' });
  expect(reserve(microphones, 'z', 'screen_share').decision).toMatchObject({ code: 'SOURCE_FULL' });
});

test.each(['microphone', 'camera', 'screen_share'] as const)('Watch cannot reserve %s', (source) => {
  const result = applySourceCommand(empty, { ...request('watch', source), role: 'watch', action: 'reserve' });
  expect(result).toEqual({ state: empty, decision: { status: 'rejected', code: 'READ_ONLY' } });
  expect(result.state).toBe(empty);
});

test('same grant retries return the held reservation and a different grant cannot take the holder slot', () => {
  const pending = reserve(empty, 'a', 'camera');
  expect(reserve(pending.state, 'a', 'camera', start + 5)).toEqual(pending);
  expect(reserve(pending.state, 'a', 'camera').state).toBe(pending.state);
  const otherGrant = applySourceCommand(pending.state, {
    ...request('a', 'camera'), grantId: 'replacement-grant', action: 'reserve',
  });
  expect(otherGrant).toEqual({ state: pending.state, decision: { status: 'ignored' } });
  const active = update(pending.state, 'a', 'camera', 'confirmStarted', 1, start + 1);
  expect(active.decision).toEqual({ status: 'active', revision: 2 });
  expect(reserve(active.state, 'a', 'camera', start + 2)).toEqual(active);
  expect(active.state.reservations).toHaveLength(1);
});

test('an active screen and then a revoking screen keep capacity until confirmed removal', () => {
  const pending = reserve(empty, 'a', 'screen_share').state;
  const active = update(pending, 'a', 'screen_share', 'confirmStarted', 1, start + 1).state;
  expect(reserve(active, 'b', 'screen_share', start + 2).decision).toMatchObject({ code: 'SOURCE_FULL' });
  expect(update(active, 'a', 'screen_share', 'confirmRemoved', 2, start + 2).state).toBe(active);

  const stopped = update(active, 'a', 'screen_share', 'stop', 2, start + 3);
  expect(stopped.decision).toEqual({ status: 'revoking', revision: 3 });
  expect(update(stopped.state, 'a', 'screen_share', 'stop', 3, start + 4).state).toBe(stopped.state);
  expect(reserve(stopped.state, 'b', 'screen_share', start + 4).decision).toMatchObject({ code: 'SOURCE_FULL' });
  expect(update(stopped.state, 'a', 'screen_share', 'confirmRemoved', 2, start + 4).state).toBe(stopped.state);

  const removed = update(stopped.state, 'a', 'screen_share', 'confirmRemoved', 3, start + 5);
  expect(removed.decision).toEqual({ status: 'stopped', revision: 4 });
  expect(removed.state.reservations).toEqual([]);
  expect(update(removed.state, 'a', 'screen_share', 'confirmRemoved', 3, start + 6).state).toBe(removed.state);
  expect(reserve(removed.state, 'b', 'screen_share', start + 6).decision.status).toBe('pending');
});

test.each(['stop', 'cancel'] as const)('%s revokes a pending camera and prevents late start', (action) => {
  const pending = reserve(empty, 'a', 'camera').state;
  const revoking = update(pending, 'a', 'camera', action, 1, start + 1);
  expect(revoking.decision).toEqual({ status: 'revoking', revision: 2 });
  expect(update(revoking.state, 'a', 'camera', 'confirmStarted', 1, start + 2)).toEqual({
    state: revoking.state, decision: { status: 'ignored' },
  });
  const others = ['b', 'c', 'd'].reduce((state, holder) => reserve(state, holder, 'camera', start + 2).state, revoking.state);
  expect(reserve(others, 'e', 'camera', start + 3).decision).toMatchObject({ code: 'SOURCE_FULL' });
  const released = update(others, 'a', 'camera', 'confirmRemoved', 2, start + 4);
  expect(reserve(released.state, 'e', 'camera', start + 5).decision.status).toBe('pending');
});

test('expire at exactly 15 seconds, retain the slot, and reject a late confirmation even without a sweep', () => {
  const pending = reserve(empty, 'a', 'screen_share').state;
  const original = held(pending, 'a', 'screen_share');
  expect(original.startByMs).toBe(start + 15_000);
  Object.freeze(original);
  Object.freeze(pending.reservations);
  Object.freeze(pending);

  const lastOnTime = start + 14_999;
  const deadline = start + 15_000;
  expect(expireSourceSlots(pending, lastOnTime)).toBe(pending);
  const timely = update(pending, 'a', 'screen_share', 'confirmStarted', 1, lastOnTime);
  expect(timely.decision.status).toBe('active');
  expect(expireSourceSlots(timely.state, deadline + 90_000)).toBe(timely.state);

  const expired = expireSourceSlots(pending, deadline);
  expect(held(expired, 'a', 'screen_share')).toMatchObject({ status: 'revoking', revision: 2 });
  expect(expireSourceSlots(expired, deadline + 1)).toBe(expired);
  expect(reserve(expired, 'b', 'screen_share', deadline).decision).toMatchObject({ code: 'SOURCE_FULL' });
  expect(update(pending, 'a', 'screen_share', 'confirmStarted', 1, deadline))
    .toEqual({ state: expired, decision: { status: 'ignored' } });
  expect(update(expired, 'a', 'screen_share', 'confirmStarted', 2, deadline).state).toBe(expired);
  expect(update(expired, 'a', 'screen_share', 'confirmRemoved', 2, deadline).state.reservations).toEqual([]);
  expect(original.status).toBe('pending');
});

test('an old session, epoch, grant or revision cannot advance a reservation', () => {
  const pending = reserve(empty, 'a', 'camera').state;
  const attempt = { ...request('a', 'camera', start + 1), action: 'confirmStarted', revision: 1 } as const;
  for (const change of [{ sessionId: 'other' }, { epoch: 6 }, { grantId: 'other' }, { revision: 0 }]) {
    const result = applySourceCommand(pending, { ...attempt, ...change });
    expect(result).toEqual({ state: pending, decision: { status: 'ignored' } });
    expect(result.state).toBe(pending);
  }
  expect(applySourceCommand(pending, {
    ...request('b', 'camera'), epoch: 6, action: 'reserve',
  }).state).toBe(pending);
});

test('a late removal never deletes a new reservation for the same holder and grant', () => {
  const pending = reserve(empty, 'a', 'camera').state;
  const revoking = update(pending, 'a', 'camera', 'cancel', 1, start + 1).state;
  const removed = update(revoking, 'a', 'camera', 'confirmRemoved', 2, start + 2).state;
  const replacement = reserve(removed, 'a', 'camera', start + 3);
  expect(replacement.decision).toEqual({ status: 'pending', revision: 4 });
  expect(update(replacement.state, 'a', 'camera', 'confirmRemoved', 2, start + 4)).toEqual({
    state: replacement.state, decision: { status: 'ignored' },
  });
});
