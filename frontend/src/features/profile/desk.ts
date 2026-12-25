import type { Desk, Slots } from '@nexus/contracts';

export function ownedItems(desk: Desk) {
  return [...desk.badgeItems.filter(item => item.isMine), ...desk.surprises.found];
}

export function place(slots: Slots, index: number, key: string | null) {
  const keys = slots.map(item => item?.key ?? null);
  const previous = key === null ? -1 : keys.indexOf(key);
  if (previous !== -1) keys[previous] = keys[index];
  keys[index] = key;
  return keys;
}
