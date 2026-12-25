import { expect, test } from 'vitest';
import { canChat } from '../../src/modules/discussion/policies/policy.ts';
import { stateOf } from '../../src/modules/sessions/policies/policy.ts';

for (const phase of ['PROBLEM', 'DISCUSSION', 'SOLUTION', 'SUMMARY', null] as const)
  for (const onBreak of [false, true])
    test(`chat in ${phase} with break=${onBreak}`, () => {
      expect(canChat({ phase, onBreak })).toBe(phase === 'PROBLEM' && !onBreak ? 'CHAT_LOCKED' : null);
    });

test.each([[null, 'open'], ['focus', 'focusing'], ['short_break', 'break'], ['long_break', 'break']] as const)(
  'state of %s', (type, state) => expect(stateOf(type)).toBe(state),
);
