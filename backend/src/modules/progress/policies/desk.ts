// The catalogue. An entry is never deleted or renamed by key once merged.
export const BADGE_ITEMS = [
  { key: 'bookshelf', name: 'Bookshelf', emoji: '📚', badgesNeeded: 1 },
  { key: 'energy_orb', name: 'Energy Orb', emoji: '⚡', badgesNeeded: 3 },
  { key: 'trophy', name: 'Trophy', emoji: '🏆', badgesNeeded: 5 },
  { key: 'star_fragment', name: 'Star Fragment', emoji: '🌟', badgesNeeded: 10 },
] as const;
export const SURPRISE_ITEMS = [
  { key: 'plant', name: 'Plant', emoji: '🪴' },
  { key: 'mug', name: 'Mug', emoji: '☕' },
  { key: 'rubber_duck', name: 'Rubber Duck', emoji: '🦆' },
  { key: 'globe', name: 'Globe', emoji: '🌍' },
  { key: 'telescope', name: 'Telescope', emoji: '🔭' },
  { key: 'puzzle', name: 'Puzzle', emoji: '🧩' },
  { key: 'radio', name: 'Radio', emoji: '📻' },
  { key: 'rocket', name: 'Rocket', emoji: '🚀' },
] as const;
export const SURPRISE_ONE_IN = 3;
export const DESK_SLOTS = 6;

export function ownedItems(badgeCount: number, foundKeys: readonly string[]) {
  return new Set<string>([
    ...BADGE_ITEMS.filter(item => badgeCount >= item.badgesNeeded).map(item => item.key), ...foundKeys]);
}

export function slotsAllowed(slots: (string | null)[], owned: ReadonlySet<string>) {
  const placed = slots.filter(key => key !== null);
  return slots.length === DESK_SLOTS && new Set(placed).size === placed.length && placed.every(key => owned.has(key));
}

/** A found key, null for a miss, undefined if there is nothing left to draw. */
export function draw(foundKeys: readonly string[], randomInt: (max: number) => number) {
  const left = SURPRISE_ITEMS.filter(item => !foundKeys.includes(item.key));
  if (!left.length) return undefined;
  return randomInt(SURPRISE_ONE_IN) === 0 ? left[randomInt(left.length)].key : null;
}

// A key the catalogue does not know is an empty place.
export function places(keys: (string | null)[]) {
  return keys.map(key => {
    const item = [...BADGE_ITEMS, ...SURPRISE_ITEMS].find(item => item.key === key);
    return item ? { key: item.key, name: item.name, emoji: item.emoji } : null;
  });
}
