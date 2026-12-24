import '@testing-library/jest-dom/vitest';
import { notifyManager } from '@tanstack/react-query';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

notifyManager.setScheduler(queueMicrotask);

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

// Reject getUserMedia by default so StudyRoom takes the "media off" join path
Object.defineProperty(navigator, 'mediaDevices', {
  configurable: true,
  writable: true,
  value: {
    getUserMedia: vi.fn().mockRejectedValue(new Error('Permission denied')),
  },
});

// No-op WebRTC globals for jsdom
function fakeTransceiver(kind: string, direction: string) {
  return {
    direction,
    sender: {
      track: null as unknown,
      async replaceTrack(track: unknown) {
        this.track = track;
      },
    },
    receiver: { track: { kind } },
  };
}

class FakeRTCPeerConnection {
  ontrack: ((ev: unknown) => void) | null = null;
  onicecandidate: ((ev: unknown) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  connectionState = 'new';
  signalingState = 'stable';
  private transceivers: ReturnType<typeof fakeTransceiver>[] = [];

  addTrack() {
    return {};
  }
  addTransceiver(kind: string, init?: { direction?: string }) {
    const transceiver = fakeTransceiver(kind, init?.direction ?? 'sendrecv');
    this.transceivers.push(transceiver);
    return transceiver;
  }
  getTransceivers() {
    return this.transceivers;
  }
  async createOffer() {
    return { type: 'offer', sdp: 'fake-offer-sdp' };
  }
  async createAnswer() {
    return { type: 'answer', sdp: 'fake-answer-sdp' };
  }
  async setLocalDescription() {}
  async setRemoteDescription(description?: { type?: string }) {
    if (description?.type === 'offer' && this.transceivers.length === 0) {
      this.addTransceiver('audio', { direction: 'recvonly' });
      this.addTransceiver('video', { direction: 'recvonly' });
    }
  }
  async addIceCandidate() {}
  close() {
    this.connectionState = 'closed';
  }
}

// jsdom has no MediaStream
class FakeMediaStream {
  private tracks: { kind?: string }[];
  constructor(tracks: { kind?: string }[] = []) {
    this.tracks = [...tracks];
  }
  addTrack(track: { kind?: string }) {
    if (!this.tracks.includes(track)) this.tracks.push(track);
  }
  removeTrack(track: { kind?: string }) {
    this.tracks = this.tracks.filter((t) => t !== track);
  }
  getTracks() {
    return [...this.tracks];
  }
  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === 'audio');
  }
  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === 'video');
  }
}

Object.defineProperty(globalThis, 'MediaStream', {
  configurable: true,
  writable: true,
  value: FakeMediaStream,
});

class FakeRTCSessionDescription {
  type: string;
  sdp: string;
  constructor(init: { type?: string; sdp?: string } = {}) {
    this.type = init.type ?? 'offer';
    this.sdp = init.sdp ?? '';
  }
}

class FakeRTCIceCandidate {
  candidate: string;
  constructor(init: { candidate?: string } = {}) {
    this.candidate = init.candidate ?? '';
  }
}

Object.defineProperty(globalThis, 'RTCPeerConnection', {
  configurable: true,
  writable: true,
  value: FakeRTCPeerConnection,
});

Object.defineProperty(globalThis, 'RTCSessionDescription', {
  configurable: true,
  writable: true,
  value: FakeRTCSessionDescription,
});

Object.defineProperty(globalThis, 'RTCIceCandidate', {
  configurable: true,
  writable: true,
  value: FakeRTCIceCandidate,
});

// Stub scrollIntoView
Element.prototype.scrollIntoView = vi.fn();

// Stub IntersectionObserver for motion/react whileInView
class FakeIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

Object.defineProperty(globalThis, 'IntersectionObserver', {
  configurable: true,
  writable: true,
  value: FakeIntersectionObserver,
});

// Stub ResizeObserver and Pointer Capture for Radix UI primitives in jsdom
class FakeResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

Object.defineProperty(globalThis, 'ResizeObserver', {
  configurable: true,
  writable: true,
  value: FakeResizeObserver,
});

if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
}
if (!Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = () => {};
}
if (!Element.prototype.releasePointerCapture) {
  Element.prototype.releasePointerCapture = () => {};
}
