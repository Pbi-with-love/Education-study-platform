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
class FakeRTCPeerConnection {
  ontrack: ((ev: unknown) => void) | null = null;
  onicecandidate: ((ev: unknown) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  connectionState = 'new';

  addTrack() {
    return {};
  }
  async createOffer() {
    return { type: 'offer', sdp: 'fake-offer-sdp' };
  }
  async createAnswer() {
    return { type: 'answer', sdp: 'fake-answer-sdp' };
  }
  async setLocalDescription() {}
  async setRemoteDescription() {}
  async addIceCandidate() {}
  close() {
    this.connectionState = 'closed';
  }
}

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
