import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { GroupLastSessionResponse, Room } from '@nexus/contracts';
import { GroupHeader, LastSession, MemberList, RoomCard } from '../../src/features/groups';
import { fixturePublicRoom } from '../helpers/fixtures';
import { makeGroup, maya, me, member, sam } from '../helpers/groups';

const ADMIN_LINE =
  "Admins of Nexus can look into the group's room when needed, as a viewer without a name. Each time is logged with a reason.";
const SEEN_LINE = 'Members see who was in the last session and how long each one focused.';

const room: Room = { ...fixturePublicRoom, state: 'focusing', participantCount: 3 };

describe('header', () => {
  const header = (props: Partial<Parameters<typeof GroupHeader>[0]> = {}) =>
    render(
      <GroupHeader
        group={makeGroup('member')}
        role="member"
        streak={{ weeks: 3, thisWeek: false, timeZone: 'Asia/Ho_Chi_Minh' }}
        streakFailed={false}
        onRetryStreak={() => {}}
        onEdit={() => {}}
        onLeave={() => {}}
        {...props}
      />,
    );

  it('shows logo, name, members, the streak and its rule', () => {
    header();
    expect(screen.getByRole('heading', { level: 2, name: 'DSA Club' })).toBeInTheDocument();
    expect(screen.getByText('3 of 12 members')).toBeInTheDocument();
    expect(screen.getByText('3 weeks in a row')).toBeInTheDocument();
    expect(screen.getByText('This week is still open.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'A week counts when at least two members study together for 10 minutes in one session of this group. Weeks start on Monday, Asia/Ho_Chi_Minh.',
      ),
    ).toBeInTheDocument();
  });

  it('says when there is no streak', () => {
    header({ streak: { weeks: 0, thisWeek: false, timeZone: 'Asia/Ho_Chi_Minh' } });
    expect(screen.getByText('No streak yet.')).toBeInTheDocument();
    expect(screen.queryByText('This week is still open.')).not.toBeInTheDocument();
  });

  it('shows no number while the streak loads', () => {
    header({ streak: undefined });
    expect(screen.queryByText(/in a row|No streak/)).not.toBeInTheDocument();
    expect(screen.getByText('3 of 12 members')).toBeInTheDocument();
  });

  it('offers to load a failed streak again, without the old number', async () => {
    const onRetry = vi.fn();
    header({ streakFailed: true, onRetryStreak: onRetry });
    expect(screen.getByText('Could not load the streak.')).toBeInTheDocument();
    expect(screen.queryByText(/in a row/)).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it.each([
    ['owner', ['Edit group', 'Leave group']],
    ['moderator', ['Leave group']],
    ['member', ['Leave group']],
  ] as const)('has the group menu of a %s', async (role, items) => {
    header({ role });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Group menu' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(items);
  });
});

describe('study room', () => {
  const card = (props: Partial<Parameters<typeof RoomCard>[0]> = {}) =>
    render(
      <RoomCard
        room={null}
        status="loaded"
        isOpening={false}
        error=""
        inOtherRoom={false}
        onOpen={() => {}}
        onRetry={() => {}}
        {...props}
      />,
    );

  it('opens a closed room with one button and says who sees what', async () => {
    const onOpen = vi.fn();
    card({ onOpen });
    expect(screen.getByText(SEEN_LINE)).toBeInTheDocument();
    expect(screen.getByText(ADMIN_LINE)).toBeInTheDocument();
    expect(screen.queryByText(/online/)).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open the study room' }));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it.each([
    ['open', 'Open', 1, '1 person online'],
    ['focusing', 'Focusing', 3, '3 people online'],
    ['break', 'On a break', 0, '0 people online'],
  ] as const)('shows a room that is %s', (state, label, participantCount, online) => {
    card({ room: { ...room, state, participantCount } });
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getByText(online)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go to the study room' })).toBeEnabled();
  });

  it('waits for the answer before the button works', () => {
    card({ room: undefined, status: 'loading' });
    expect(screen.getByRole('button', { name: 'Open the study room' })).toBeDisabled();
  });

  it('shows no old number after a failed load, and keeps the button usable', async () => {
    const onRetry = vi.fn();
    card({ room, status: 'failed', onRetry });
    expect(screen.getByText('Could not load this.')).toBeInTheDocument();
    expect(screen.queryByText(/online|Focusing/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open the study room' })).toBeEnabled();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('says it is opening', () => {
    card({ isOpening: true });
    expect(screen.getByRole('button', { name: 'Opening...' })).toBeDisabled();
  });

  it('shows a refusal above the button', () => {
    card({ error: 'This room is full right now.' });
    expect(screen.getByRole('alert')).toHaveTextContent('This room is full right now.');
  });

  it('does not send me out of another room unasked', () => {
    card({ inOtherRoom: true });
    const button = screen.getByRole('button', { name: 'Open the study room' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('You are in another room right now. Leave it first.');
  });
});

const session: NonNullable<GroupLastSessionResponse['lastSession']> = {
  sessionId: 's1',
  startedAt: '2026-12-18T10:00:00.000Z',
  endedAt: '2026-12-18T11:05:00.000Z',
  goalsDone: 3,
  goalsTotal: 5,
  questions: { total: 4, answered: 2 },
  participants: [
    { ...sam, focusMinutes: 0 },
    { ...maya, focusMinutes: 25 },
  ],
  guestCount: 1,
};

describe('last session', () => {
  const block = (props: Partial<Parameters<typeof LastSession>[0]> = {}) =>
    render(<LastSession lastSession={session} status="loaded" onRetry={() => {}} {...props} />);

  it('lists measured facts, members in the order received, no ranking', () => {
    block();
    expect(screen.getByText('18 Dec 2026 · 1 h 5 min')).toBeInTheDocument();
    expect(screen.getByText('3 of 5 done')).toBeInTheDocument();
    expect(screen.getByText('2 of 4 answered')).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem').map((row) => row.textContent);
    expect(rows[0]).toContain('Sam Lee');
    expect(rows[0]).toContain('0 min focused');
    expect(rows[1]).toContain('Maya Chen');
    expect(rows[1]).toContain('25 min focused');
    expect(screen.getByText('and 1 guest')).toBeInTheDocument();
    expect(screen.queryByText(/great|top|discussed|well done/i)).not.toBeInTheDocument();
  });

  it('says what was not used and counts several guests', () => {
    block({
      lastSession: { ...session, goalsTotal: 0, goalsDone: 0, questions: { total: 0, answered: 0 }, guestCount: 2 },
    });
    expect(screen.getByText('No goals were set.')).toBeInTheDocument();
    expect(screen.getByText('No questions were asked.')).toBeInTheDocument();
    expect(screen.getByText('and 2 guests')).toBeInTheDocument();
  });

  it('leaves guests out when there were none', () => {
    block({ lastSession: { ...session, guestCount: 0 } });
    expect(screen.queryByText(/guest/)).not.toBeInTheDocument();
  });

  it('is one sentence when there was no session', () => {
    block({ lastSession: null });
    expect(screen.getByText('No session yet. The last one shows up here.')).toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('shows no number while loading', () => {
    block({ lastSession: undefined, status: 'loading' });
    expect(screen.queryByText(/No session yet|min/)).not.toBeInTheDocument();
  });

  it('fails on its own', async () => {
    const onRetry = vi.fn();
    block({ status: 'failed', onRetry });
    expect(screen.getByText('Could not load this.')).toBeInTheDocument();
    expect(screen.queryByText(/min focused/)).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe('members', () => {
  const list = (role: 'owner' | 'moderator' | 'member', onAction = vi.fn(), onInvite = vi.fn()) => {
    render(
      <MemberList
        group={makeGroup(role)}
        myUserId={me.userId}
        role={role}
        busyKey={null}
        headingRef={createRef()}
        onAction={onAction}
        onInvite={onInvite}
      />,
    );
    return { onAction, onInvite };
  };
  const row = (name: string) => screen.getByText(name).closest('li')!;

  it('names everyone with picture, role as text and "You"', () => {
    list('owner');
    expect(within(row('Alex Rivera')).getByText('You · Owner')).toBeInTheDocument();
    expect(within(row('Maya Chen')).getByText('Moderator')).toBeInTheDocument();
    expect(within(row('Sam Lee')).queryByText(/Owner|Moderator|Member|You/)).not.toBeInTheDocument();
    expect(row('Alex Rivera').querySelector('img')).not.toBeNull();
  });

  it.each([
    ['owner', 'Maya Chen', ['Make owner', 'Remove as moderator', 'Remove from group', 'Report']],
    ['owner', 'Sam Lee', ['Make owner', 'Make moderator', 'Remove from group', 'Report']],
    ['moderator', 'Sam Lee', ['Remove from group', 'Report']],
    ['member', 'Maya Chen', ['Report']],
  ] as const)('offers a %s only their tools for %s', async (role, name, items) => {
    list(role);
    await userEvent.setup().click(screen.getByRole('button', { name: `Actions for ${name}` }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(items);
  });

  it.each([
    ['owner', ['Alex Rivera']],
    ['moderator', ['Alex Rivera']],
    ['member', ['Alex Rivera']],
  ] as const)('gives a %s no menu for themselves', (role, names) => {
    list(role);
    for (const name of names) {
      expect(screen.queryByRole('button', { name: `Actions for ${name}` })).not.toBeInTheDocument();
    }
  });

  it('has Invite for owner and moderator only', () => {
    list('moderator');
    expect(screen.getByRole('button', { name: 'Invite' })).toBeInTheDocument();
  });

  it('has no Invite for a member', () => {
    list('member');
    expect(screen.queryByRole('button', { name: 'Invite' })).not.toBeInTheDocument();
  });

  it('reports the chosen action with the person', async () => {
    const user = userEvent.setup();
    const { onAction } = list('owner');
    await user.click(screen.getByRole('button', { name: 'Actions for Sam Lee' }));
    await user.click(screen.getByRole('menuitem', { name: 'Make moderator' }));
    expect(onAction).toHaveBeenCalledWith(
      'makeModerator',
      expect.objectContaining(member(sam, 'member')),
      expect.anything(),
    );
  });
});
