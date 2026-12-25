import { expect, it } from 'vitest';
import { ownedItems, place } from '../../src/features/profile/desk';
import { deskFixture } from '../helpers/profile';

it('lists earned achievement items before found items and excludes locked ones', () => {
  expect(ownedItems(deskFixture.desk).map(item => item.key)).toEqual(['mug', 'globe']);
});
it('swaps, moves, removes and preserves places without mutating their input', () => {
  const { slots } = deskFixture.desk;
  expect(place(slots, 2, 'mug')).toEqual(['globe', null, 'mug', null, null, null]);
  expect(place(slots, 1, 'mug')).toEqual([null, 'mug', 'globe', null, null, null]);
  expect(place(slots, 0, null)).toEqual([null, null, 'globe', null, null, null]);
  expect(place(slots, 0, 'mug')).toEqual(['mug', null, 'globe', null, null, null]);
  expect(slots[0]?.key).toBe('mug');
});
