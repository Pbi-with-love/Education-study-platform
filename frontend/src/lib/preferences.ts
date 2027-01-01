export type PreferenceKey = 'focusMode' | 'camera' | 'microphone' | `hallView.${string}`;

const memory = new Map<PreferenceKey, boolean>();

function storageKey(key: PreferenceKey): string {
  return `nexus.preference.${key}`;
}

export function getPreference(key: PreferenceKey, fallback: boolean): boolean {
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
    return memory.get(key) ?? fallback;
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

export function clearPreferences(): void {
  memory.clear();
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith('nexus.')) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Storage may be unavailable; in-memory preferences are already cleared.
  }
}
