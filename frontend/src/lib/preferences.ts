// Stub for spec 028; the tests in tests/unit/preferences.test.ts describe it.
export type PreferenceKey = 'focusMode' | 'camera' | 'microphone';

export function getPreference(_key: PreferenceKey, _fallback: boolean): boolean {
  throw new Error('not implemented');
}

export function setPreference(_key: PreferenceKey, _value: boolean): void {
  throw new Error('not implemented');
}
