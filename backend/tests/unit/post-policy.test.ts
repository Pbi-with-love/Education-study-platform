import { expect, test } from 'vitest';
import { canMark, pickNotable } from '../../src/modules/discussion/policies/policy.ts';
import { isEstablished } from '../../src/modules/identity/index.ts';

test('only a reader who is neither the author nor quoted may mark', () => {
  expect(canMark({ isAuthor: false, isContributor: false })).toBe(true);
  expect(canMark({ isAuthor: true, isContributor: false })).toBe(false);
  expect(canMark({ isAuthor: false, isContributor: true })).toBe(false);
});

test('an account counts from 7 days on', () => {
  const at = new Date('2026-12-08T00:00:00Z');
  expect(isEstablished(new Date('2026-12-01T00:00:00Z'), at)).toBe(true);
  expect(isEstablished(new Date('2026-12-01T00:00:00.001Z'), at)).toBe(false);
});

const row = (id: string, authorUserId: string, marks: number, day = 1) =>
  ({ id, authorUserId, marks, publishedAt: new Date(Date.UTC(2026, 11, day)) });
const ids = (rows: { id: string }[]) => rows.map(r => r.id);

test('most marks first, then newest', () => {
  expect(ids(pickNotable([row('old', 'a', 6, 1), row('top', 'b', 9), row('new', 'c', 6, 2)], new Set())))
    .toEqual(['top', 'new', 'old']);
});

test('no covered post, one per author, at most five', () => {
  expect(ids(pickNotable([row('covered', 'a', 9), row('second', 'a', 7), row('third', 'a', 6)], new Set(['covered']))))
    .toEqual(['second']);
  expect(ids(pickNotable([1, 2, 3, 4, 5, 6].map(n => row('p' + n, 'u' + n, 20 - n)), new Set())))
    .toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
  expect(pickNotable([], new Set())).toEqual([]);
});
