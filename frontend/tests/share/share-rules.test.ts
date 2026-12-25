import { expect, it } from 'vitest';
import { canMake, describeShare, previewOf } from '../../src/features/share-links/shares';
import { fixtureUserAchievements, fixtureUserMetrics } from '../helpers/fixtures';

const blank = { showName: false, badges: [], studyMinutes: false, focusMinutes: false, streakDays: false };
it('needs a badge or a number and cannot use numbers without metrics', () => {
  expect(canMake({ ...blank, showName: true })).toBe(false);
  expect(canMake({ ...blank, studyMinutes: true })).toBe(true);
  expect(previewOf({ ...blank, studyMinutes: true }, 'Alex', [], null, '2026-12-24').studyMinutes).toBeNull();
});
it('describes the selected badges and the actual number values', () => {
  const badge = fixtureUserAchievements.achievements[0];
  const share = previewOf({ ...blank, showName: true, studyMinutes: true, badges: [badge.code] }, 'Alex', [badge], { ...fixtureUserMetrics, totalMinutes: 725 }, '2026-12-24');
  expect(share).toEqual({ name: 'Alex', badges: [{ name: badge.name, description: badge.description, rarity: badge.rarity }], studyMinutes: 725, focusMinutes: null, streakDays: null, asOf: '2026-12-24' });
  expect(describeShare(share)).toBe(`${badge.name}, study time 12 h 5 min, with your name`);
});
