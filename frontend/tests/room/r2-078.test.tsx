import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Room, TrendingTopic } from '@nexus/contracts';
import { describe, expect, it, vi } from 'vitest';
import { RoomCard } from '../../src/features/explore/components/RoomCard';
import TrendingTopicsSection from '../../src/features/explore/TrendingTopicsSection';
import { fixturePublicRoom } from '../helpers/fixtures';

function makeRoom(overrides: Partial<Room> = {}): Room {
  return {
    ...fixturePublicRoom,
    ...overrides,
  };
}

function makeTopic(index: number, overrides: Partial<TrendingTopic> = {}): TrendingTopic {
  return {
    id: `topic-${index}`,
    name: `Topic ${index}`,
    category: index % 2 === 0 ? 'engineering' : 'programming',
    slug: `topic-${index}`,
    levelHint: 'intermediate',
    roomCount: index,
    learnerCount: index * 3,
    ...overrides,
  };
}

describe('Spec 078 — RoomCard discovery redesign', () => {
  it('renders honest empty, singular occupied, multi occupied, and full capacity states with clamped visual bars', async () => {
    const user = userEvent.setup();
    const onView = vi.fn();

    const { rerender, container } = render(
      <RoomCard
        room={makeRoom({
          id: 'room-empty',
          slug: 'quiet-empty',
          title: 'Morning Reading Desk',
          participantCount: 0,
          maxCapacity: 8,
          state: 'open',
        })}
        onView={onView}
      />,
    );

    expect(screen.getByText(/Hosted by Alex Rivera · 0 of 8 people online/)).toBeInTheDocument();
    expect(screen.getByText(/Empty · 8 seats open/i)).toBeInTheDocument();
    let bar = container.querySelector<HTMLElement>('[data-slot="occupancy-bar"]');
    expect(bar).not.toBeNull();
    expect(bar).toHaveAttribute('data-occupancy-state', 'empty');
    expect(bar?.style.width).toBe('0%');

    // Singular occupied room
    rerender(
      <RoomCard
        room={makeRoom({
          id: 'room-one',
          slug: 'solo-desk',
          title: 'Anatomy Flashcards',
          participantCount: 1,
          maxCapacity: 2,
          state: 'focusing',
        })}
        onView={onView}
      />,
    );

    expect(screen.getByText(/Hosted by Alex Rivera · 1 of 2 person online/)).toBeInTheDocument();
    expect(screen.getByText(/1 seat open/i)).toBeInTheDocument();
    bar = container.querySelector<HTMLElement>('[data-slot="occupancy-bar"]');
    expect(bar).toHaveAttribute('data-occupancy-state', 'occupied');
    expect(bar?.style.width).toBe('50%');

    // Full room still permits preview and does not imply guaranteed membership
    rerender(
      <RoomCard
        room={makeRoom({
          id: 'room-full',
          slug: 'full-sprint',
          title: 'Calculus Problem Set',
          participantCount: 10,
          maxCapacity: 10,
          state: 'focusing',
        })}
        onView={onView}
      />,
    );

    expect(screen.getByText(/Hosted by Alex Rivera · 10 of 10 people online/)).toBeInTheDocument();
    expect(screen.getByText(/Full · Preview or watch silently/i)).toBeInTheDocument();
    bar = container.querySelector<HTMLElement>('[data-slot="occupancy-bar"]');
    expect(bar).toHaveAttribute('data-occupancy-state', 'full');
    expect(bar?.style.width).toBe('100%');

    const viewBtn = screen.getByRole('button', { name: 'View room Calculus Problem Set' });
    expect(viewBtn).toBeEnabled();
    await user.click(viewBtn);
    expect(onView).toHaveBeenCalledTimes(1);
    expect(onView).toHaveBeenCalledWith('full-sprint');
  });

  it('clamps out-of-range participant counts and falls back host name cleanly', () => {
    const { rerender, container } = render(
      <RoomCard
        room={makeRoom({
          hostName: '',
          participantCount: 14,
          maxCapacity: 10,
        })}
        onView={vi.fn()}
      />,
    );

    expect(screen.getByText(/Hosted by Nexus member/)).toBeInTheDocument();
    let bar = container.querySelector<HTMLElement>('[data-slot="occupancy-bar"]');
    expect(bar).toHaveAttribute('data-occupancy-state', 'full');
    expect(bar?.style.width).toBe('100%');

    rerender(
      <RoomCard
        room={makeRoom({
          participantCount: -3,
          maxCapacity: 10,
        })}
        onView={vi.fn()}
      />,
    );

    bar = container.querySelector<HTMLElement>('[data-slot="occupancy-bar"]');
    expect(bar).toHaveAttribute('data-occupancy-state', 'empty');
    expect(bar?.style.width).toBe('0%');
  });

  it('gives Focus, Discussion and Chill distinct accessible visual cues separate from current state', () => {
    const cases = [
      { roomType: 'focus', state: 'focusing' as const, stateLabel: 'Focusing', atmosphere: 'Quiet focus', motif: 'focus' },
      { roomType: 'discussion', state: 'open' as const, stateLabel: 'Open', atmosphere: 'Open discussion', motif: 'discussion' },
      { roomType: 'chill', state: 'break' as const, stateLabel: 'On a break', atmosphere: 'Relaxed chill', motif: 'chill' },
    ];

    for (const c of cases) {
      const { container, unmount } = render(
        <RoomCard
          room={makeRoom({
            id: `room-${c.roomType}`,
            roomType: c.roomType,
            state: c.state,
          })}
          onView={vi.fn()}
        />,
      );

      const atmosphere = container.querySelector<HTMLElement>('[data-slot="room-atmosphere"]');
      expect(atmosphere).not.toBeNull();
      expect(atmosphere).toHaveAttribute('data-room-type', c.roomType);
      expect(atmosphere).toHaveTextContent(c.atmosphere);

      const motif = atmosphere?.querySelector<SVGElement>('svg[aria-hidden="true"]');
      expect(motif).not.toBeNull();
      expect(motif).toHaveAttribute('data-motif', c.motif);

      // Current state stays separate from atmosphere cue
      const stateBadge = screen.getByText(c.stateLabel);
      expect(atmosphere?.contains(stateBadge)).toBe(false);

      unmount();
    }
  });

  it('degrades unknown room types gracefully without leaking raw codes and has no nested interactive controls', () => {
    const { container } = render(
      <RoomCard
        room={makeRoom({
          roomType: 'experimental_silent_pod',
          title: 'Late Night Essay Review',
        })}
        onView={vi.fn()}
      />,
    );

    expect(container.textContent).not.toContain('experimental_silent_pod');
    const atmosphere = container.querySelector<HTMLElement>('[data-slot="room-atmosphere"]');
    expect(atmosphere).not.toBeNull();
    expect(atmosphere).toHaveAttribute('data-room-type', 'unknown');
    expect(atmosphere).toHaveTextContent('Study space');
    expect(atmosphere?.querySelector('svg[aria-hidden="true"][data-motif="neutral"]')).not.toBeNull();

    // Only one interactive button, no nested interactive elements
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].querySelector('button, a')).toBeNull();
  });
});

describe('Spec 078 — TrendingTopicsSection discovery tiles', () => {
  it('preserves order, enforces top-six limit, exposes real counts, decorative motif and discoverable Explore action', async () => {
    const user = userEvent.setup();
    const onTopicPlay = vi.fn();
    const topics = Array.from({ length: 8 }, (_, idx) =>
      makeTopic(idx + 1, {
        name: idx === 0 ? 'Giải thuật & Cấu trúc dữ liệu nâng cao' : `Subject ${idx + 1}`,
        slug: `subject-${idx + 1}`,
        learnerCount: idx === 0 ? 1 : (idx + 1) * 4,
        roomCount: idx === 0 ? 1 : idx + 2,
      }),
    );

    const { container } = render(
      <TrendingTopicsSection
        query=""
        topics={topics}
        filteredTopics={topics}
        onTopicPlay={onTopicPlay}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Trending Topics' })).toBeInTheDocument();

    const cards = container.querySelectorAll<HTMLElement>('[data-slot="card"]');
    expect(cards).toHaveLength(6);

    // Order preserved
    const headings = Array.from(cards).map((c) => within(c).getByRole('heading', { level: 4 }).textContent);
    expect(headings).toEqual([
      'Giải thuật & Cấu trúc dữ liệu nâng cao',
      'Subject 2',
      'Subject 3',
      'Subject 4',
      'Subject 5',
      'Subject 6',
    ]);

    // First tile: singular counts, decorative motif, visible discoverable action text, preserved accessible name
    const firstCard = cards[0];
    expect(firstCard).toHaveTextContent('1 learner');
    expect(firstCard).toHaveTextContent('1 room');
    expect(firstCard.querySelector('svg[aria-hidden="true"][data-motif="topic"]')).not.toBeNull();

    const firstBtn = within(firstCard).getByRole('button', {
      name: 'Find rooms for Giải thuật & Cấu trúc dữ liệu nâng cao',
    });
    expect(firstBtn).toHaveTextContent(/Find rooms/i);

    await user.click(firstBtn);
    expect(onTopicPlay).toHaveBeenCalledTimes(1);
    expect(onTopicPlay).toHaveBeenCalledWith('subject-1');
  });

  it('preserves Matching Topics heading, accessible names, empty trending state and hidden empty search state', async () => {
    const user = userEvent.setup();
    const onTopicPlay = vi.fn();
    const matching = [makeTopic(1, { name: 'Biochemistry', slug: 'biochemistry', learnerCount: 5, roomCount: 2 })];

    const { rerender, container } = render(
      <TrendingTopicsSection
        query="bio"
        topics={matching}
        filteredTopics={matching}
        onTopicPlay={onTopicPlay}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Matching Topics' })).toBeInTheDocument();
    const matchBtn = screen.getByRole('button', { name: 'Open study rooms for Biochemistry' });
    expect(matchBtn).toHaveTextContent(/Open study rooms/i);
    await user.click(matchBtn);
    expect(onTopicPlay).toHaveBeenCalledWith('biochemistry');

    // Empty search results -> renders nothing
    rerender(
      <TrendingTopicsSection query="zzz" topics={matching} filteredTopics={[]} onTopicPlay={onTopicPlay} />,
    );
    expect(container.firstChild).toBeNull();

    // Empty trending state -> shows empty card
    rerender(
      <TrendingTopicsSection query="" topics={[]} filteredTopics={[]} onTopicPlay={onTopicPlay} />,
    );
    expect(
      screen.getByText('No trending topics yet. Topics will appear as rooms are created.'),
    ).toBeInTheDocument();
  });
});
