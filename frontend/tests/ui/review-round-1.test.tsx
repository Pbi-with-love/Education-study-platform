import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Topbar from '../../src/components/layout/Topbar';
import ActiveRoomsSection from '../../src/features/explore/ActiveRoomsSection';
import ProfileCard from '../../src/features/profile/ProfileCard';
import VirtualDesk from '../../src/features/profile/VirtualDesk';
import Login from '../../src/pages/Login';
import { fixturePublicRoom, fixtureUser } from '../helpers/fixtures';

describe('Spec 031b review round 1 checks', () => {
  it('ProfileCard shows Level as the third figure and whole numbers for XP and reputation', () => {
    render(
      <ProfileCard
        displayName="Alex Rivera"
        avatarUrl={fixtureUser.avatarUrl}
        level={4}
        rawRepScore="240.00"
        repScoreNum={240}
        xpForNextLevel={400}
        xpProgress={60}
        headline="Distributed Systems Learner"
        achievementCount={2}
        onEditClick={vi.fn()}
      />,
    );

    expect(screen.queryByText('Progress')).not.toBeInTheDocument();
    expect(screen.queryByText('60%')).not.toBeInTheDocument();
    expect(screen.getByText('Level')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();

    expect(screen.queryByText(/240\.00/)).not.toBeInTheDocument();
    expect(screen.getByText('240 XP')).toBeInTheDocument();
    expect(screen.getByText('240')).toBeInTheDocument();
  });

  it('VirtualDesk uses a 4-column grid at all sizes', () => {
    const { container } = render(<VirtualDesk unlockedDeskCount={2} />);
    const grid = container.querySelector('.grid');
    expect(grid).not.toBeNull();
    expect(grid!.className).toContain('grid-cols-4');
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
