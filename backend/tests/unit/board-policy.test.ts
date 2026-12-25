import { test, expect } from 'vitest';
import { canPublish, canRemoveAnswer, isCovered } from '../../src/modules/discussion/policies/policy.ts';

test('publish needs ownership, ended session and no accepted answer', () => {
  for (const own of [true,false]) for (const open of [true,false]) for (const accepted of [true,false])
    expect(canPublish(own,open,accepted)).toBe(!own ? 'QUESTION_NOT_FOUND' : open || accepted ? 'INVALID_STATE' : null);
});
test('answer removal needs authorship or asker', () => {
  for (const author of [true,false]) for (const asker of [true,false])
    expect(canRemoveAnswer(author,asker)).toBe(author || asker);
});
test('cover starts at three', () => {
  expect([2,3,4].map(isCovered)).toEqual([false,true,true]);
});
