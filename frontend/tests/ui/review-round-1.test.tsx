import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Topbar from '../../src/components/layout/Topbar';
import ActiveRoomsSection from '../../src/features/explore/ActiveRoomsSection';
import ProfileCard from '../../src/features/profile/ProfileCard';
import DeskPlaces from '../../src/features/profile/DeskPlaces';
import Login from '../../src/pages/Login';
import { fixturePublicRoom, fixtureUser } from '../helpers/fixtures';

describe('Spec 031b review round 1 checks', () => {
  it('ProfileCard shows measured stats and bio without Level, XP, or reputation', () => {
    render(
      <ProfileCard
        displayName="Alex Rivera"
        avatarUrl={fixtureUser.avatarUrl}
        headline="Distributed Systems Learner"
        bio="Exploring graph theory."
        streak={{ state: 'ready', value: '4 days' }}
        studyTime={{ state: 'ready', value: '6 h' }}
        achievements={{ state: 'ready', value: '2' }}
        onEditClick={vi.fn()}
        onSettingsClick={vi.fn()}
      />,
    );

    expect(screen.queryByText('Progress')).not.toBeInTheDocument();
    expect(screen.queryByText('Level')).not.toBeInTheDocument();
    expect(screen.queryByText(/(^|[^a-z])XP\b/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Reputation/i)).not.toBeInTheDocument();
    expect(screen.getByText('4 days')).toBeInTheDocument();
    expect(screen.getByText('6 h')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('DeskPlaces uses a 3-column grid at all sizes', () => {
    const { container } = render(<DeskPlaces slots={[null, null, null, null, null, null]} />);
    const grid = container.querySelector('.grid');
    expect(grid).not.toBeNull();
    expect(grid!.className).toContain('grid-cols-3');
    expect(grid!.className).not.toContain('grid-cols-2');
  });

  it('ActiveRoomsSection sets title={room.title} on room title headings', () => {
    const longTitle = 'A'.repeat(120);
    render(
      <ActiveRoomsSection
        query=""
        searchQuery=""
        filteredRooms={[{ ...fixturePublicRoom, title: longTitle }]}
        roomsSectionRef={{ current: null }}
        onJoinRoom={vi.fn()}
      />,
    );

    const heading = screen.getByRole('heading', { level: 4, name: longTitle });
    expect(heading).toHaveAttribute('title', longTitle);
  });

  it('Topbar clear-search button is size-11 and search input has text-ellipsis', () => {
    render(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={fixtureUser}
        onLogout={vi.fn()}
        searchQuery="graph"
        onSearch={vi.fn()}
      />,
    );

    const searchInput = screen.getByLabelText('Search topics or rooms');
    expect(searchInput.className).toContain('text-ellipsis');

    const clearBtn = screen.getByRole('button', { name: 'Clear search' });
    expect(clearBtn.className).toContain('size-11');
  });

  it('Login renders a 16px spinner before "Please wait..." while submitting', () => {
    render(
      <Login
        mode="login"
        onModeChange={vi.fn()}
        onBack={vi.fn()}
        onSubmit={vi.fn()}
        isSubmitting
        errorMessage=""
      />,
    );

    const submitBtn = screen.getByRole('button', { name: /Please wait\.\.\./i });
    expect(submitBtn).toBeDisabled();
    const spinner = submitBtn.querySelector('svg.animate-spin');
    expect(spinner).not.toBeNull();
    expect(spinner!.getAttribute('width')).toBe('16');
    expect(spinner!.getAttribute('height')).toBe('16');
  });
});
