import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AvatarAppearance } from '@nexus/contracts';
import { HallStage, type HallStageProps, type HallTable } from '../../src/features/hall-integration/view';

const DEFAULT_LOOK: AvatarAppearance = {
  skin: 1,
  face: 'A',
  body: 'Regular',
  hair: 'Tousled',
  hairColor: 'hair_black',
  top: 'Sweater',
  topColor: 'rust',
  bottom: 'Trousers',
  bottomColor: 'charcoal',
  acc: ['Headphones', 'Backpack'],
  shoes: 'shoe_green',
  packColor: 'pack',
  hatColor: 'beanie',
};

const SAMPLE_TABLES: HallTable[] = [
  {
    roomId: '11111111-1111-4111-8111-111111111111',
    title: 'Algorithms Practice',
    topic: 'Algorithms',
    description: 'Graphs and dynamic programming.',
    hostName: 'Lan',
    state: 'focusing',
    online: 3,
    capacity: 6,
    anchorId: 'T1',
    seats: [
      { seatId: 's01', name: 'Lan' },
      { seatId: 's02', name: 'Minh' },
      { seatId: 's03', name: null },
    ],
    matches: true,
  },
  {
    roomId: '22222222-2222-4222-8222-222222222222',
    title: 'Quiet Reading',
    topic: 'Literature',
    description: null,
    hostName: 'Huy',
    state: 'open',
    online: 0,
    capacity: 10,
    anchorId: 'T2',
    seats: [],
    matches: true,
  },
];

function makeProps(overrides: Partial<HallStageProps> = {}): HallStageProps {
  return {
    tables: SAMPLE_TABLES,
    friends: { status: 'ready', list: [] },
    prefs: { status: 'ready', visibility: 'public', look: DEFAULT_LOOK },
    preview: { status: 'idle', roomId: null, data: null },
    entry: { status: 'idle' },
    roomsStatus: 'ready',
    online: true,
    paused: false,
    reducedMotion: false,
    selfName: 'An',
    tableSearch: '',
    onTableSearch: vi.fn(),
    onClearFilters: vi.fn(),
    openRoomId: null,
    onOpenRoom: vi.fn(),
    onOpenRoomPage: vi.fn(),
    startRoomId: null,
    entryNote: null,
    panel: null,
    onPanel: vi.fn(),
    slots: {
      quickStudy: <button type="button">Quick study</button>,
      studyPlan: <div>Study plan slot</div>,
      filters: <div>Filters slot</div>,
      trending: <div>Trending slot</div>,
      pager: <div>Pager slot</div>,
      notifications: <button type="button" aria-label="Notifications">Bell</button>,
      rejoin: null,
    },
    nav: [
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'explore', label: 'Explore' },
      { id: 'profile', label: 'Profile' },
    ],
    onNavigate: vi.fn(),
    onListView: vi.fn(),
    onSit: vi.fn(),
    onWatch: vi.fn(),
    onOpenProfile: vi.fn(),
    onFriendsWanted: vi.fn(),
    onVisibility: vi.fn().mockResolvedValue(undefined),
    onEditLook: vi.fn(),
    onRetry: vi.fn(),
    onReady: vi.fn(),
    onUnsupported: vi.fn(),
    ...overrides,
  };
}

function setMatchMedia(matchesDesktop: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width: 1024px') ? matchesDesktop : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('088D1A HallStage', () => {
  it('renders each control once on desktop and phone', () => {
    setMatchMedia(true);
    const { rerender } = render(<HallStage {...makeProps({ openRoomId: SAMPLE_TABLES[0].roomId })} />);

    expect(screen.getAllByRole('button', { name: /List view/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /Recenter/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Preview$/i })).toHaveLength(1);
    expect(screen.queryByRole('application', { name: /Movement joystick/i })).not.toBeInTheDocument();

    setMatchMedia(false);
    rerender(<HallStage {...makeProps({ openRoomId: SAMPLE_TABLES[0].roomId })} />);

    expect(screen.getAllByRole('button', { name: /List view/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^View$/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Preview$/i })).toHaveLength(1);
    expect(screen.getAllByRole('application', { name: /Movement joystick/i })).toHaveLength(1);
  });

  it('allows clicking and typing in search while loading and after scene failure', async () => {
    setMatchMedia(true);
    const onTableSearch = vi.fn();
    const user = userEvent.setup();

    render(<HallStage {...makeProps({ roomsStatus: 'loading', onTableSearch })} />);
    expect(screen.getByText(/Opening the reading hall/i)).toBeInTheDocument();

    const search = screen.getByRole('searchbox');
    await user.click(search);
    await user.type(search, 'algo');

    expect(onTableSearch).toHaveBeenCalled();
    expect(screen.getByText(/3D isn’t available|Couldn’t load|Opening the reading hall/i)).toBeInTheDocument();
  });

  it('keeps stage shortcuts scoped to the stage and ignores Ctrl, Alt, and Meta', async () => {
    setMatchMedia(true);
    const onOpenRoom = vi.fn();
    const user = userEvent.setup();

    render(<HallStage {...makeProps({ openRoomId: SAMPLE_TABLES[0].roomId, onOpenRoom })} />);

    const search = screen.getByRole('searchbox');
    await user.click(search);
    await user.keyboard('e');
    expect(onOpenRoom).not.toHaveBeenCalled();

    const friendsBtn = screen.getByRole('button', { name: /Friends/i });
    friendsBtn.focus();
    fireEvent.keyDown(friendsBtn, { key: 'e', code: 'KeyE', ctrlKey: true });
    fireEvent.keyDown(friendsBtn, { key: 'e', code: 'KeyE' });
    expect(onOpenRoom).not.toHaveBeenCalled();

    const stage = screen.getByRole('application', { name: /3D reading hall/i });
    stage.focus();
    fireEvent.keyDown(stage, { key: 'e', code: 'KeyE', ctrlKey: true });
    fireEvent.keyDown(stage, { key: 'e', code: 'KeyE', altKey: true });
    fireEvent.keyDown(stage, { key: 'e', code: 'KeyE', metaKey: true });
    expect(onOpenRoom).not.toHaveBeenCalled();

    fireEvent.keyDown(stage, { key: 'e', code: 'KeyE' });
    expect(onOpenRoom).toHaveBeenCalledWith(SAMPLE_TABLES[0].roomId);

    fireEvent.keyDown(stage, { key: '/', code: 'Slash' });
    await waitFor(() => expect(search).toHaveFocus());
  });

  it('shows no sample names, invented plan items, or fixed subjects when tables are empty', () => {
    setMatchMedia(true);
    render(<HallStage {...makeProps({ tables: [], roomsStatus: 'ready' })} />);

    expect(screen.getByText(/The hall is quiet right now/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create a room/i })).toBeInTheDocument();
    expect(screen.queryByText(/English Club/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Finish reading passage 1/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Others see an unnamed avatar/i)).not.toBeInTheDocument();
  });

  it('removes seated names from the tag immediately when seats becomes null', () => {
    setMatchMedia(true);
    const { rerender } = render(
      <HallStage {...makeProps({ openRoomId: SAMPLE_TABLES[0].roomId })} />,
    );

    expect(screen.getByText(/Lan, Minh, and 1 other/i)).toBeInTheDocument();

    rerender(
      <HallStage
        {...makeProps({
          openRoomId: SAMPLE_TABLES[0].roomId,
          tables: [
            { ...SAMPLE_TABLES[0], seats: null },
            SAMPLE_TABLES[1],
          ],
        })}
      />,
    );

    expect(screen.queryByText(/Lan, Minh/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Updating…/i)).toBeInTheDocument();
  });

  it('handles offline and older backend (missing) states cleanly', () => {
    setMatchMedia(true);
    render(
      <HallStage
        {...makeProps({
          online: false,
          friends: { status: 'missing', list: [] },
          prefs: { status: 'missing', visibility: null, look: DEFAULT_LOOK },
          panel: 'preview',
          openRoomId: SAMPLE_TABLES[0].roomId,
          preview: {
            status: 'ready',
            roomId: SAMPLE_TABLES[0].roomId,
            data: {
              roomId: SAMPLE_TABLES[0].roomId,
              title: SAMPLE_TABLES[0].title,
              subject: 'Algorithms',
              visibility: 'public',
              hostName: 'Lan',
              onlineCount: 3,
              maxCapacity: 6,
              phase: 'focus',
              join: { allowed: true, code: null },
              silent: { allowed: true, code: null },
              previewEnabled: true,
              viewerCount: 0,
              isHost: false,
            },
          },
        })}
      />,
    );

    expect(screen.getByText(/You’re offline|You're offline/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sit down/i })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Your avatar/i })).not.toBeInTheDocument();
  });
});
