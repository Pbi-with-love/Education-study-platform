import { expect, test, vi } from 'vitest';
import { setupBrowserInbound, unresolvedReceiverIds } from '../../helpers/media/browser-inbound.ts';
import { createInboundLedger } from '../../helpers/media/inbound-ledger.ts';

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

test('stream negotiation alone does not count as media on a muted preallocated receiver', async () => {
  const track = Object.assign(new EventTarget(), { id: 'placeholder', kind: 'video', muted: true, readyState: 'live' });
  const receiver = {
    getStats: async () => new Map(),
    getSynchronizationSources: () => [],
    getContributingSources: () => [],
  };
  class Peer extends EventTarget {
    connectionState = 'connected';
    addTransceiver = () => ({ receiver });
    getStats = async () => new Map();
  }
  vi.stubGlobal('window', { RTCPeerConnection: Peer, setInterval: vi.fn() });
  try {
    setupBrowserInbound(createInboundLedger, unresolvedReceiverIds);
    const connection = new window.RTCPeerConnection();
    connection.addTransceiver('video', { direction: 'recvonly' });
    connection.dispatchEvent(Object.assign(new Event('track'), { receiver, track, streams: [{}] }));
    const first = await window.fixtureInbound.sample();
    expect(first.receivers).toMatchObject([{ idleProven: true, receivingObserved: false }]);

    track.dispatchEvent(new Event('unmute'));
    const afterMedia = await window.fixtureInbound.sample();
    expect(afterMedia.receivers).toMatchObject([{ idleProven: false, receivingObserved: true }]);
  } finally { vi.unstubAllGlobals(); }
});
