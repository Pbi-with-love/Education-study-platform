export function roomTypeLabel(type: string): string | null {
  if (type === 'focus') return 'Focus';
  if (type === 'discussion') return 'Discussion';
  if (type === 'chill') return 'Chill';
  return null;
}
