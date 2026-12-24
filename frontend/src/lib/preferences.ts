export type PreferenceKey = 'focusMode' | 'camera' | 'microphone';

const memory = new Map<PreferenceKey, boolean>();

function storageKey(key: PreferenceKey): string {
  return `nexus.preference.${key}`;
}

export function getPreference(key: PreferenceKey, fallback: boolean): boolean {
  if (memory.has(key)) return memory.get(key) ?? fallback;
  try {
    const value = window.localStorage.getItem(storageKey(key));
    if (value === 'true') {
      memory.set(key, true);
      return true;
    }
    if (value === 'false') {
      memory.set(key, false);
      return false;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function setPreference(key: PreferenceKey, value: boolean): void {
  memory.set(key, value);
  try {
    window.localStorage.setItem(storageKey(key), String(value));
  } catch {
    // The in-memory value remains available until reload.
  }
}
