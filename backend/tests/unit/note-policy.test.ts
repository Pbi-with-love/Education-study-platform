import { describe, expect, test } from 'vitest';
import { noteStep } from '../../src/modules/discussion/policies/policy.ts';

const people = {
  pinner: { isPinner: true, isContributor: false },
  contributor: { isPinner: false, isContributor: true },
  both: { isPinner: true, isContributor: true },
  stranger: { isPinner: false, isContributor: false },
};
const statuses = ['none', 'asked', 'agreed', 'declined'] as const;
const NF = 'NOTE_NOT_FOUND', NO = 'INVALID_STATE';
// One cell per status, in the order above.
const table = {
  share: { pinner: ['none', 'asked', 'agreed', 'declined'], contributor: [NF, NF, NF, NF],
    both: ['none', 'asked', 'agreed', 'declined'], stranger: [NF, NF, NF, NF] },
  delete: { pinner: ['none', 'asked', 'agreed', 'declined'], contributor: [NF, NF, NF, NF],
    both: ['none', 'asked', 'agreed', 'declined'], stranger: [NF, NF, NF, NF] },
  publish: { pinner: ['asked', 'asked', 'agreed', NO], contributor: [NF, NF, NF, NF],
    both: ['agreed', 'asked', 'agreed', NO], stranger: [NF, NF, NF, NF] },
  unpublish: { pinner: ['none', 'none', 'none', 'declined'], contributor: [NF, NF, NF, NF],
    both: ['none', 'none', 'none', 'declined'], stranger: [NF, NF, NF, NF] },
  agree: { pinner: [NF, NF, NF, NF], contributor: [NF, 'agreed', 'agreed', 'agreed'],
    both: [NF, 'agreed', 'agreed', 'agreed'], stranger: [NF, NF, NF, NF] },
  decline: { pinner: [NF, NF, NF, NF], contributor: [NF, 'declined', 'declined', 'declined'],
    both: [NF, 'declined', 'declined', 'declined'], stranger: [NF, NF, NF, NF] },
} as const;

describe.each(Object.keys(table) as (keyof typeof table)[])('%s', command => {
  test.each(Object.keys(people) as (keyof typeof people)[])('by the %s, from every status', who => {
    expect(statuses.map(status => {
      const step = noteStep(command, status, { ...people[who], contributorGone: false });
      return 'error' in step ? step.error : step.status;
    })).toEqual(table[command][who]);
  });
});

test('a deleted contributor can never be asked again, and the pinner can still take the request back', () => {
  const who = { isPinner: true, isContributor: false, contributorGone: true };
  for (const status of statuses) expect(noteStep('publish', status, who)).toEqual({ error: NO });
  expect(noteStep('unpublish', 'agreed', who)).toEqual({ status: 'none' });
});
