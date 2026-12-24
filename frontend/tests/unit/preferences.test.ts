import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A fresh import is what a reload gives: the module starts again, the storage stays.
async function load() {
  vi.resetModules();
  return import('../../src/lib/preferences');
}

describe('remembered switches (spec 028)', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('gives the fallback until something was set', async () => {
    const { getPreference } = await load();
    expect(getPreference('focusMode', true)).toBe(true);
    expect(getPreference('camera', false)).toBe(false);
    expect(window.localStorage.length).toBe(0);
  });

  it('remembers a choice after a reload, each key on its own', async () => {
    const first = await load();
    first.setPreference('focusMode', false);
    first.setPreference('microphone', true);

    const second = await load();
    expect(second.getPreference('focusMode', true)).toBe(false);
    expect(second.getPreference('microphone', false)).toBe(true);
    expect(second.getPreference('camera', false)).toBe(false);
  });

  it('keeps a choice until reload when storage is blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    const first = await load();
    expect(first.getPreference('focusMode', true)).toBe(true);
    first.setPreference('focusMode', false);
    expect(first.getPreference('focusMode', true)).toBe(false);

    const second = await load();
    expect(second.getPreference('focusMode', true)).toBe(true);
  });
});
