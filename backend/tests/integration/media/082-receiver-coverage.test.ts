import { expect, test } from 'vitest';
import { unresolvedReceiverIds } from '../../helpers/media/browser-inbound.ts';

const microphone = { trackId: 'mic', retired: false, idleProven: false };
const camera = { trackId: 'cam', retired: false, idleProven: false };
const missing = { trackId: 'unresolved', retired: false, idleProven: false };
const attributed = new Set(['mic', 'cam']);
const normalRtp = ['mic', 'cam'];

test('a native receiver with no SDK attribution and no RTP report makes screen absence unknown', () => {
  expect(unresolvedReceiverIds([microphone, camera, missing], attributed, normalRtp)).toEqual(['unresolved']);
});

test('retirement cannot erase the uncertainty of an unresolved receiver', () => {
  const retired = { ...missing, retired: true };
  expect(unresolvedReceiverIds([microphone, camera, retired], attributed, normalRtp)).toEqual(['unresolved']);
});

test('late SDK and RTP attribution resolves the same previously unknown receiver', () => {
  const retired = { ...missing, retired: true };
  expect(unresolvedReceiverIds([microphone, camera, retired], attributed, normalRtp)).toEqual(['unresolved']);
  expect(unresolvedReceiverIds(
    [microphone, camera, retired], new Set([...attributed, missing.trackId]), [...normalRtp, missing.trackId],
  )).toEqual([]);
});

test('a fully accounted inventory permits zero, but unexpected inbound RTP invalidates an idle proof', () => {
  const idle = { trackId: 'idle', retired: false, idleProven: true };
  expect(unresolvedReceiverIds([microphone, camera, idle], attributed, normalRtp)).toEqual([]);
  expect(unresolvedReceiverIds([microphone, camera, idle], attributed, [...normalRtp, idle.trackId])).toEqual(['idle']);
});
