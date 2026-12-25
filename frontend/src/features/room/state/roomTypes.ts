export const ROOM_TYPE_LABELS = {
  focus: 'Focus',
  discussion: 'Discussion',
  chill: 'Chill',
} as const;

export function roomTypeLabel(type: string): string | null {
  return Object.hasOwn(ROOM_TYPE_LABELS, type)
    ? ROOM_TYPE_LABELS[type as keyof typeof ROOM_TYPE_LABELS]
    : null;
}
