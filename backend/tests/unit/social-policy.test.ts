import { expect, test } from 'vitest';
import { access, mergePage } from '../../src/modules/social/policies/policy.ts';

const flags = [true, false];
for (const self of flags) for (const shares of flags) for (const removed of flags)
  test(`permissions self=${self} shares=${shares} removed=${removed}`, () => {
    expect(access(self, shares, removed)).toEqual({
      canFollow: !self && shares && !removed, showCounts: self || (shares && !removed),
    });
  });

test.each([0,20,21])('merge %i ties across kinds', size => {
  const rows = Array.from({length:size}, (_,i) => ({id:String(i).padStart(2,'0'),at:'same'}));
  const result = mergePage([[],rows.filter((_,i)=>i%2),rows.filter((_,i)=>!(i%2))],20);
  expect(result).toEqual({items:rows.reverse().slice(0,20), nextCursor:size>20?'same_01':null});
});
