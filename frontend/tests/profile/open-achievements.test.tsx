import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import AchievementsSection from '../../src/features/profile/AchievementsSection';

const open = [
  { code: 'SECOND', name: 'Second room', description: 'Study in another room.', rarity: 'rare' },
  { code: 'FIRST_GOAL', name: 'First goal', description: 'Reach your goal.', rarity: 'common' },
];

it('folds unearned achievements, preserving server order and text', () => {
  render(<AchievementsSection achievements={[]} open={open} />);
  const fold = screen.getByText('Not earned yet');
  expect(fold.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(fold);
  expect(fold.closest('details')).toHaveAttribute('open');
  const panel = fold.closest('details')!;
  expect(panel.textContent).toMatch(/Second room.*Study in another room.*rare.*First goal.*Reach your goal.*common/);
  expect(screen.queryByRole('progressbar')).toBeNull();
});
it('omits the heading when empty or loading', () => {
  const view = render(<AchievementsSection achievements={[]} open={[]} />);
  expect(screen.queryByText('Not earned yet')).toBeNull();
  view.rerender(<AchievementsSection achievements={null} />);
  expect(screen.queryByText('Not earned yet')).toBeNull();
});
