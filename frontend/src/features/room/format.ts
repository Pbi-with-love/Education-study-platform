import type { PomodoroState } from '@nexus/contracts';

export function formatTime(value?: string | number | Date | null): string {
  if (!value) return '';
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatPomodoroTime(state: PomodoroState | null): string {
  if (!state) return '00:00';
  let ms: number;
  if (state.status === 'paused') {
    ms = Math.max(0, state.remainingMs || 0);
  } else {
    ms = Math.max(0, (state.endsAt || 0) - Date.now());
  }
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}
