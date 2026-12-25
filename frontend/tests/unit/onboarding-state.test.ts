import { describe, expect, it } from 'vitest';
import {
  GOAL_MAX,
  MAX_TOPICS,
  afterRegister,
  canSave,
} from '../../src/features/onboarding';

describe('onboarding state rules', () => {
  it('exports MAX_TOPICS = 5 and GOAL_MAX = 300', () => {
    expect(MAX_TOPICS).toBe(5);
    expect(GOAL_MAX).toBe(300);
  });

  it('routes afterRegister through /onboarding except for room links', () => {
    expect(afterRegister('/explore')).toEqual({
      to: '/onboarding',
      state: { from: '/explore' },
    });
    expect(afterRegister('/dashboard?x=1')).toEqual({
      to: '/onboarding',
      state: { from: '/dashboard?x=1' },
    });
    expect(afterRegister('/rooms')).toEqual({
      to: '/onboarding',
      state: { from: '/rooms' },
    });
    expect(afterRegister('/onboarding')).toEqual({
      to: '/onboarding',
      state: { from: '/explore' },
    });
    expect(afterRegister('/rooms/abc')).toEqual({ to: '/rooms/abc' });
    expect(afterRegister('/rooms/abc?invite=xyz')).toEqual({ to: '/rooms/abc?invite=xyz' });
    expect(afterRegister('/groups')).toEqual({ to: '/onboarding', state: { from: '/groups' } });
    expect(afterRegister('/groups/abc?invite=xyz')).toEqual({ to: '/groups/abc?invite=xyz' });
  });

  it('validates topic count (1..5), level, and goal length by code points (including emoji)', () => {
    expect(canSave({ topicIds: [], level: 'beginner', goal: '' })).toBe(false);
    expect(canSave({ topicIds: ['t1'], level: null, goal: '' })).toBe(false);
    expect(canSave({ topicIds: ['t1'], level: 'beginner', goal: '' })).toBe(true);
    expect(
      canSave({ topicIds: ['t1', 't2', 't3', 't4', 't5'], level: 'advanced', goal: '' }),
    ).toBe(true);
    expect(
      canSave({ topicIds: ['t1', 't2', 't3', 't4', 't5', 't6'], level: 'advanced', goal: '' }),
    ).toBe(false);

    // 300 emoji = 600 UTF-16 code units, 300 Unicode code points -> allowed
    expect(
      canSave({ topicIds: ['t1'], level: 'intermediate', goal: '🎯'.repeat(300) }),
    ).toBe(true);
    expect(
      canSave({ topicIds: ['t1'], level: 'intermediate', goal: '🎯'.repeat(301) }),
    ).toBe(false);
  });
});
