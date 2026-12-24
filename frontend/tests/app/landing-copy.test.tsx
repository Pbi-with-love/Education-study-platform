import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Landing from '../../src/pages/Landing';
import { fixtureUser } from '../helpers/fixtures';

describe('Landing CTA copy by auth state (spec 031 review)', () => {
  it('shows sign-in prompt when logged out and direct room prompt when logged in', () => {
    const { rerender } = render(
      <Landing
        currentUser={null}
        onStart={vi.fn()}
        onOpenLogin={vi.fn()}
        onLogout={vi.fn()}
      />,
    );

    expect(
      screen.getByText('Sign in to join an open room or create one for your group.'),
    ).toBeInTheDocument();

    rerender(
      <Landing
        currentUser={fixtureUser}
        onStart={vi.fn()}
        onOpenLogin={vi.fn()}
        onLogout={vi.fn()}
      />,
    );

    expect(
      screen.getByText('Join an open room or create one for your group.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Sign in to join an open room/i),
    ).not.toBeInTheDocument();
  });
});
