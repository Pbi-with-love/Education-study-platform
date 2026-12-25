import { test, expect } from 'vitest';
import { canVote, canAccept } from '../../src/modules/discussion/policies/policy.ts';

test('only own vote refused, only asker or controller accepts', () => {
  for (const isAsker of [false,true]) {
    expect(canVote(isAsker)).toBe(isAsker ? 'OWN_QUESTION' : null);
    for (const isController of [false,true])
      expect(canAccept({ isAsker,isController })).toBe(isAsker || isController ? null : 'NOT_ASKER');
  }
});
