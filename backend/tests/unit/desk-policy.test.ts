import { expect, test } from 'vitest';
import { BADGE_ITEMS, DESK_SLOTS, SURPRISE_ITEMS, SURPRISE_ONE_IN, draw, ownedItems, slotsAllowed }
  from '../../src/modules/progress/policies/desk.ts';

const surprises = ['plant', 'mug', 'rubber_duck', 'globe', 'telescope', 'puzzle', 'radio', 'rocket'];

test('the catalogue', () => {
  expect(BADGE_ITEMS.map(i => [i.key, i.emoji, i.badgesNeeded])).toEqual(
    [['bookshelf', '📚', 1], ['energy_orb', '⚡', 3], ['trophy', '🏆', 5], ['star_fragment', '🌟', 10]]);
  expect(SURPRISE_ITEMS.map(i => i.key)).toEqual(surprises);
  expect(SURPRISE_ITEMS.map(i => i.emoji)).toEqual(['🪴', '☕', '🦆', '🌍', '🔭', '🧩', '📻', '🚀']);
  expect([SURPRISE_ONE_IN, DESK_SLOTS]).toEqual([3, 6]);
});

test.each([
  [0, []], [1, ['bookshelf']], [2, ['bookshelf']], [3, ['bookshelf', 'energy_orb']],
  [5, ['bookshelf', 'energy_orb', 'trophy']], [10, ['bookshelf', 'energy_orb', 'trophy', 'star_fragment']],
])('owned items at %i badges', (badges, keys) => {
  expect([...ownedItems(badges, [])]).toEqual(keys);
  expect([...ownedItems(badges, ['rocket'])]).toEqual([...keys, 'rocket']);
});

const owned = ownedItems(1, ['plant']);
const row = (...keys: (string | null)[]) => [...keys, ...Array(6 - keys.length).fill(null)];
test.each([
  ['empty', row(), true], ['two of mine', row('bookshelf', null, 'plant'), true],
  ['unknown key', row('nope'), false], ['not mine yet', row('trophy'), false],
  ['not found', row('mug'), false], ['twice', row('plant', 'plant'), false],
  ['too short', [null, null, null, null, null], false], ['too long', [...row(), null], false],
])('slots: %s', (_, slots, allowed) => {
  expect(slotsAllowed(slots, owned)).toBe(allowed);
});

test.each([
  ['none', []], ['seven', surprises.slice(0, 7)],
])('every result of randomInt with %s found', (_, found) => {
  const open = surprises.filter(key => !found.includes(key));
  const results: (string | null | undefined)[] = [];
  for (let first = 0; first < 3; first++)
    for (let pick = 0; pick < open.length; pick++) {
      const answers = [first, pick], asked: number[] = [];
      results.push(draw(found, max => (asked.push(max), answers.shift()!)));
      expect(asked).toEqual(first ? [3] : [3, open.length]);
    }
  expect(results.filter(Boolean)).toEqual(open); // each open item once, a find in exactly 1 of 3
  expect(results.filter(r => r === null)).toHaveLength(2 * open.length);
});

test('with all eight found there is no draw', () => {
  expect(draw(surprises, () => { throw Error('asked'); })).toBeUndefined();
});
