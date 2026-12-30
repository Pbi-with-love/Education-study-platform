import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HallOverlay,
  applyAsyncError,
  applyAsyncResponse,
  buildTableUrlSearch,
  createInitialAsyncState,
  dedupeTables,
  filterFriends,
  filterTables,
  formatListPhaseLabel,
  formatNowLine,
  formatOccupancy,
  formatPhaseLabel,
  getAvatarInitials,
  getPermittedFriendTable,
  resolvePreviewModel,
  startAsyncRequest,
  type HallActionState,
  type HallFriendItem,
  type HallOverlayProps,
  type HallPreviewState,
  type HallTableItem,
  type HallTablePreview,
} from '../../src/features/hall-overlay';

const SAMPLE_TABLES: readonly HallTableItem[] = [
  {
    roomId: 'room-english-club',
    title: 'English Club',
    subject: 'Languages',
    description: 'Academic reading and vocabulary practice.',
    onlineCount: 3,
    maxCapacity: 6,
    phase: 'focus',
    remainingText: '24:38 left',
    hostName: 'Lan',
    visibility: 'public',
    anchor: { xPct: 16, yPct: 38 },
  },
  {
    roomId: 'room-ielts-reading',
    title: 'IELTS Reading',
    subject: 'Languages',
    description: 'Timed passage drills.',
    onlineCount: 1,
    maxCapacity: 6,
    phase: 'focus',
    remainingText: '12:05 left',
    hostName: 'Vy',
    visibility: 'public',
    anchor: { xPct: 30, yPct: 48 },
  },
  {
    roomId: 'room-kanji-day',
    title: 'Kanji a Day',
    subject: 'Languages',
    description: 'Short kanji review session.',
    onlineCount: 1,
    maxCapacity: 6,
    phase: 'break',
    remainingText: '3:40 left',
    hostName: 'Tam',
    visibility: 'public',
    anchor: { xPct: 74, yPct: 46 },
  },
  {
    roomId: 'room-quiet-table',
    title: 'Quiet Table',
    subject: 'Any subject',
    description: 'Silent solo focus.',
    onlineCount: 0,
    maxCapacity: 6,
    phase: 'not_started',
    hostName: 'Nexus',
    visibility: 'public',
    anchor: { xPct: 82, yPct: 58 },
  },
];

const SAMPLE_FRIENDS: readonly HallFriendItem[] = [
  {
    userId: 'friend-minh',
    displayName: 'Minh',
    canDiscoverTable: true,
    table: {
      roomId: 'room-english-club',
      title: 'English Club',
      visibility: 'public',
      isActive: true,
    },
  },
  {
    userId: 'friend-linh',
    displayName: 'Linh',
    canDiscoverTable: true,
    table: {
      roomId: 'room-private-seminar',
      title: 'Secret Thesis Drafts',
      visibility: 'private',
      isActive: true,
    },
  },
  {
    userId: 'friend-bao',
    displayName: 'Bao',
    canDiscoverTable: false,
    table: {
      roomId: 'room-ielts-reading',
      title: 'IELTS Reading',
      visibility: 'public',
      isActive: true,
    },
  },
];

function makePreviewData(overrides: Partial<HallTablePreview> = {}): HallTablePreview {
  return {
    roomId: 'room-english-club',
    title: 'English Club',
    subject: 'Languages',
    visibility: 'public',
    hostName: 'Lan',
    onlineCount: 3,
    maxCapacity: 6,
    phase: 'focus',
    remainingText: '24:38 left',
    join: { allowed: true, code: null },
    silent: { allowed: true, code: null },
    previewEnabled: true,
    viewerCount: 2,
    viewerNames: ['An', 'Khanh'],
    isHost: false,
    ...overrides,
  };
}

function makeOverlayProps(overrides: Partial<HallOverlayProps> = {}): HallOverlayProps {
  return {
    view: 'hall',
    layout: 'desktop',
    sceneSlot: <div data-testid="injected-scene-slot">Synthetic hall canvas</div>,
    selectedRoomId: 'room-english-club',
    tables: SAMPLE_TABLES,
    friends: SAMPLE_FRIENDS,
    preview: {
      status: 'ready',
      roomId: 'room-english-club',
      data: makePreviewData(),
    },
    actionState: { status: 'idle' },
    myTableVisibility: 'public',
    selfLabel: 'An',
    onSelect: vi.fn(),
    onPreview: vi.fn(),
    onSit: vi.fn(),
    onWatch: vi.fn(),
    onEditAvatar: vi.fn(),
    onViewChange: vi.fn(),
    onPanelChange: vi.fn(),
    onQuickStudy: vi.fn(),
    onRecenter: vi.fn(),
    onTurnCamera: vi.fn(),
    onNavigate: vi.fn(),
    onOpenFriendProfile: vi.fn(),
    onFindStudyBuddies: vi.fn(),
    onOtherTables: vi.fn(),
    onRetryTables: vi.fn(),
    onRetryFriends: vi.fn(),
    onRetryPreview: vi.fn(),
    onLeaveCurrentTable: vi.fn(),
    onMyTableVisibilityChange: vi.fn(),
    onReducedMotionChange: vi.fn(),
    ...overrides,
  };
}

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('088C pure business rules (rules.ts)', () => {
  it('formats occupancy and phase strings accurately and clamps invalid numbers', () => {
    expect(formatOccupancy(3, 6)).toBe('3 online · up to 6');
    expect(formatOccupancy(-2, Number.NaN)).toBe('0 online · up to 0');
    expect(formatPhaseLabel('focus')).toBe('Focus');
    expect(formatPhaseLabel('break')).toBe('Break');
    expect(formatPhaseLabel('open')).toBe('Open');
    expect(formatPhaseLabel('not_started')).toBe('Not started');
    expect(formatListPhaseLabel('focus')).toBe('Focusing');
    expect(formatListPhaseLabel('break')).toBe('Break');
    expect(formatListPhaseLabel('not_started')).toBe('Not started');
    expect(formatNowLine('focus', '24:38 left')).toBe('Focus · 24:38 left');
    expect(formatNowLine('not_started')).toBe('Not started');
    expect(getAvatarInitials('Minh Tran')).toBe('MT');
    expect(getAvatarInitials('An')).toBe('A');
  });

  it('deduplicates and filters tables by query and subject', () => {
    const duplicated = [...SAMPLE_TABLES, SAMPLE_TABLES[0]];
    expect(dedupeTables(duplicated)).toHaveLength(SAMPLE_TABLES.length);
    expect(filterTables(duplicated, '', 'All')).toHaveLength(4);
    expect(filterTables(duplicated, '', 'Any subject').map((t) => t.roomId)).toEqual([
      'room-quiet-table',
    ]);
    expect(filterTables(duplicated, 'kanji', 'Languages').map((t) => t.roomId)).toEqual([
      'room-kanji-day',
    ]);
    expect(filterTables(duplicated, 'kanji', 'Any subject')).toEqual([]);
  });

  it('only exposes an authorized public table for a visible friend and strips revoked permissions', () => {
    const tablesById = new Map(SAMPLE_TABLES.map((t) => [t.roomId, t]));

    expect(getPermittedFriendTable(SAMPLE_FRIENDS[0], tablesById)?.roomId).toBe(
      'room-english-club',
    );
    // Private table is never exposed even when friend permits discovery
    expect(getPermittedFriendTable(SAMPLE_FRIENDS[1], tablesById)).toBeNull();
    // Friend with canDiscoverTable=false never exposes a public table
    expect(getPermittedFriendTable(SAMPLE_FRIENDS[2], tablesById)).toBeNull();

    // Closed table is immediately stripped
    expect(
      getPermittedFriendTable(
        {
          ...SAMPLE_FRIENDS[0],
          table: { ...SAMPLE_FRIENDS[0].table!, isActive: false },
        },
        tablesById,
      ),
    ).toBeNull();

    // Authoritative table flipping from public to private strips location immediately
    const flippedTables = new Map(tablesById);
    flippedTables.set('room-english-club', {
      ...SAMPLE_TABLES[0],
      visibility: 'private',
    });
    expect(getPermittedFriendTable(SAMPLE_FRIENDS[0], flippedTables)).toBeNull();
  });

  it('never leaks private or revoked table names through friend search filtering', () => {
    const tablesById = new Map(SAMPLE_TABLES.map((t) => [t.roomId, t]));
    // Searching a private table title must NOT match Linh
    expect(filterFriends(SAMPLE_FRIENDS, 'Secret Thesis', tablesById)).toEqual([]);
    // Searching Bao's hidden public table title must NOT match Bao
    expect(filterFriends(SAMPLE_FRIENDS, 'IELTS Reading', tablesById)).toEqual([]);
    // Searching a visible friend's permitted public table matches Minh
    const byPublicTable = filterFriends(SAMPLE_FRIENDS, 'English Club', tablesById);
    expect(byPublicTable.map((entry) => entry.friend.userId)).toEqual(['friend-minh']);
    // Searching by friend name returns the friend with permittedTable = null when hidden
    const byName = filterFriends(SAMPLE_FRIENDS, 'Bao', tablesById);
    expect(byName).toHaveLength(1);
    expect(byName[0].permittedTable).toBeNull();
  });

  it('drops stale out-of-order async responses and errors', () => {
    let state = createInitialAsyncState<readonly string[]>(['initial']);
    state = startAsyncRequest(state); // req 1
    const req1 = state.latestRequestId;
    state = startAsyncRequest(state); // req 2
    const req2 = state.latestRequestId;

    // Newer response arrives first
    state = applyAsyncResponse(state, { requestId: req2, data: ['newer'] });
    expect(state.pending).toBe(false);
    expect(state.data).toEqual(['newer']);

    // Stale response and stale error from req 1 arrive late -> must be ignored
    const afterStaleSuccess = applyAsyncResponse(state, { requestId: req1, data: ['stale'] });
    expect(afterStaleSuccess.data).toEqual(['newer']);
    const afterStaleError = applyAsyncError(afterStaleSuccess, {
      requestId: req1,
      errorMessage: 'Old timeout',
    });
    expect(afterStaleError.errorMessage).toBeNull();
    expect(afterStaleError.data).toEqual(['newer']);
  });

  it('builds table URL search params without ever storing friend queries', () => {
    const query = buildTableUrlSearch({
      tableQuery: 'English',
      subject: 'Languages',
      view: 'list',
    });
    const params = new URLSearchParams(query);
    expect(params.get('q')).toBe('English');
    expect(params.get('subject')).toBe('Languages');
    expect(params.get('view')).toBe('list');
    expect(query).not.toContain('friend');

    const defaultAll = buildTableUrlSearch({ tableQuery: '', subject: 'All', view: 'hall' });
    expect(new URLSearchParams(defaultAll).has('subject')).toBe(false);
  });

  it('resolves preview permissions, host-only viewer names, last-seat loss, and leave-before-switch rules', () => {
    // Non-host never sees viewer names
    const memberModel = resolvePreviewModel(
      {
        status: 'ready',
        roomId: 'room-english-club',
        data: makePreviewData({ isHost: false, viewerCount: 2, viewerNames: ['An', 'Khanh'] }),
      },
      { status: 'idle' },
      null,
    );
    expect(memberModel.visibleViewerNames).toEqual([]);
    expect(memberModel.viewerCount).toBe(2);
    expect(memberModel.canSit).toBe(true);
    expect(memberModel.canWatch).toBe(true);

    // Host sees viewer names
    const hostModel = resolvePreviewModel(
      {
        status: 'ready',
        roomId: 'room-english-club',
        data: makePreviewData({ isHost: true, viewerCount: 2, viewerNames: ['An', 'Khanh'] }),
      },
      { status: 'idle' },
      null,
    );
    expect(hostModel.visibleViewerNames).toEqual(['An', 'Khanh']);

    // Private table never allows Watch even if silent.allowed were set
    const privateModel = resolvePreviewModel(
      {
        status: 'ready',
        roomId: 'room-private',
        data: makePreviewData({
          roomId: 'room-private',
          visibility: 'private',
          silent: { allowed: true, code: null },
        }),
      },
      { status: 'idle' },
      null,
    );
    expect(privateModel.canWatch).toBe(false);
    expect(privateModel.showWatchOption).toBe(false);

    // Last seat taken keeps preview open, disables Sit, preserves explicit Watch permission without auto-switch
    const lastSeatModel = resolvePreviewModel(
      {
        status: 'ready',
        roomId: 'room-english-club',
        data: makePreviewData({
          join: { allowed: false, code: 'ROOM_FULL' },
          silent: { allowed: true, code: null },
        }),
      },
      { status: 'last_seat_lost', roomId: 'room-english-club' },
      null,
    );
    expect(lastSeatModel.status).toBe('ready');
    expect(lastSeatModel.canSit).toBe(false);
    expect(lastSeatModel.canWatch).toBe(true);
    expect(lastSeatModel.banner?.message).toMatch(/that seat was taken/i);
    expect(lastSeatModel.banner?.offerOtherTables).toBe(true);

    // Already seated at another table -> requires Leave before switching
    const seatedElsewhereModel = resolvePreviewModel(
      {
        status: 'ready',
        roomId: 'room-english-club',
        data: makePreviewData(),
      },
      { status: 'idle' },
      { roomId: 'room-kanji-day', roomTitle: 'Kanji a Day', role: 'seated' },
    );
    expect(seatedElsewhereModel.requiresLeave).toBe(true);
    expect(seatedElsewhereModel.canSit).toBe(false);
    expect(seatedElsewhereModel.canWatch).toBe(false);
    expect(seatedElsewhereModel.banner?.offerLeave).toBe(true);

    // Preview unavailable clears stale details
    const unavailableModel = resolvePreviewModel(
      {
        status: 'unavailable',
        roomId: 'room-english-club',
        data: null,
        code: 'PREVIEW_UNAVAILABLE',
      },
      { status: 'idle' },
      null,
    );
    expect(unavailableModel.status).toBe('unavailable');
    expect(unavailableModel.canSit).toBe(false);
    expect(unavailableModel.canWatch).toBe(false);
  });
});

describe('088C HallOverlay — Hall view, scene slot, and navigation', () => {
  it('renders the injected scene slot, hall controls, selected table tag, and avoids duplicate controls', () => {
    const props = makeOverlayProps({ view: 'hall', layout: 'desktop' });
    render(<HallOverlay {...props} />);

    expect(screen.getByTestId('injected-scene-slot')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /nexus/i })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: /find a table or friend/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^friends$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /your avatar/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /quick study/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /my study plan/i })).toBeInTheDocument();
    expect(screen.getByText(/reading hall/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /recenter/i })).toBeInTheDocument();

    // Selected table tag over scene
    expect(screen.getByText('English Club')).toBeInTheDocument();
    expect(screen.getByText('3 online · up to 6')).toBeInTheDocument();

    // No duplicate List view buttons or Preview buttons over scene
    expect(screen.getAllByRole('button', { name: /list view/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^preview$/i })).toHaveLength(1);
  });

  it('avoids duplicate Preview and List view buttons in phone hall layout and exposes View controls', async () => {
    const user = userEvent.setup();
    const props = makeOverlayProps({ view: 'hall', layout: 'phone' });
    render(<HallOverlay {...props} />);

    expect(screen.getAllByRole('button', { name: /list view/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^preview$/i })).toHaveLength(1);

    const viewBtn = screen.getByRole('button', { name: /^view$/i });
    await user.click(viewBtn);

    expect(props.onPanelChange).toHaveBeenCalledWith(true);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /turn left/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /turn right/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /reset the view/i })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /turn left/i }));
    expect(props.onTurnCamera).toHaveBeenCalledWith('left');

    await user.click(within(dialog).getByRole('button', { name: /reset the view/i }));
    expect(props.onRecenter).toHaveBeenCalledTimes(1);
  });

  it('exercises Edit avatar through callback only with no avatar editor or renderer in 088C', async () => {
    const user = userEvent.setup();
    const props = makeOverlayProps({ view: 'hall', layout: 'desktop' });
    render(<HallOverlay {...props} />);

    await user.click(screen.getByRole('button', { name: /your avatar/i }));
    expect(props.onPanelChange).toHaveBeenCalledWith(true);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByText(/dyed tips/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/full outfits/i)).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /edit avatar/i }));
    expect(props.onEditAvatar).toHaveBeenCalledTimes(1);
  });

  it('opens Nexus navigation menu and reduced-motion switch, restoring focus on close', async () => {
    const user = userEvent.setup();
    const props = makeOverlayProps({ view: 'hall', layout: 'desktop', reducedMotion: false });
    render(<HallOverlay {...props} />);

    const nexusBtn = screen.getByRole('button', { name: /nexus/i });
    await user.click(nexusBtn);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /dashboard/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /rooms/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /profile/i })).toBeInTheDocument();

    const reducedSwitch = within(dialog).getByRole('switch', { name: /reduce motion/i });
    await user.click(reducedSwitch);
    expect(props.onReducedMotionChange).toHaveBeenCalledWith(true);

    await user.keyboard('{Escape}');
    expect(props.onPanelChange).toHaveBeenCalledWith(false);
    expect(nexusBtn).toHaveFocus();
  });
});

describe('088C HallOverlay — Discovery, List view, separated search, and privacy', () => {
  it('preserves selection and filters across Hall and List views', async () => {
    const user = userEvent.setup();
    const ControlledHarness: React.FC = () => {
      const [view, setView] = React.useState<'hall' | 'list'>('list');
      const [selected, setSelected] = React.useState<string | null>('room-kanji-day');
      const props = makeOverlayProps({
        view,
        selectedRoomId: selected,
        onViewChange: setView,
        onSelect: setSelected,
      });
      return <HallOverlay {...props} />;
    };

    render(<ControlledHarness />);

    const listSearch = screen.getByRole('searchbox', { name: /find a table/i });
    await user.type(listSearch, 'Kanji');
    expect(screen.getByText('Kanji a Day')).toBeInTheDocument();
    expect(screen.queryByText('English Club')).not.toBeInTheDocument();

    // Switch to 3D hall and back to List -> filter and selection persist
    await user.click(screen.getByRole('button', { name: /3d hall/i }));
    expect(screen.getByTestId('injected-scene-slot')).toBeInTheDocument();
    expect(screen.getByText('Kanji a Day')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /list view/i }));
    expect(screen.getByRole('searchbox', { name: /find a table/i })).toHaveValue('Kanji');
    expect(screen.getByText('Kanji a Day')).toBeInTheDocument();
  });

  it('keeps table and friend search separate and never writes friend queries into URLs', async () => {
    const user = userEvent.setup();
    const onTableQueryChange = vi.fn();
    const onFriendQueryChange = vi.fn();
    const props = makeOverlayProps({
      view: 'hall',
      onTableQueryChange,
      onFriendQueryChange,
    });
    render(<HallOverlay {...props} />);

    // Open Friends panel and search a friend name
    await user.click(screen.getByRole('button', { name: /^friends$/i }));
    const dialog = screen.getByRole('dialog');
    const friendInput = within(dialog).getByRole('searchbox', { name: /search my friends/i });
    await user.type(friendInput, 'Minh');

    expect(onFriendQueryChange).toHaveBeenLastCalledWith('Minh');
    expect(onTableQueryChange).not.toHaveBeenCalled();
    expect(window.location.search).not.toContain('Minh');
    expect(window.location.href).not.toContain('Minh');

    // Authorized public table shown for Minh; hidden for Linh (private) and Bao (permission false)
    expect(within(dialog).getByText('English Club')).toBeInTheDocument();
    expect(within(dialog).queryByText('Secret Thesis Drafts')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('IELTS Reading')).not.toBeInTheDocument();
  });

  it('immediately removes stale friend names and locations when a permission disappears', async () => {
    const user = userEvent.setup();
    const props = makeOverlayProps({
      view: 'hall',
      selectedFriendId: 'friend-minh',
    });
    const { rerender } = render(<HallOverlay {...props} />);

    // Open Friends panel while Minh is visible at English Club
    await user.click(screen.getByRole('button', { name: /^friends$/i }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('English Club')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: /preview english club with minh/i }),
    ).toBeInTheDocument();

    // Revoke Minh's discovery permission
    const revokedFriends = SAMPLE_FRIENDS.map((f) =>
      f.userId === 'friend-minh' ? { ...f, canDiscoverTable: false } : f,
    );
    rerender(<HallOverlay {...props} friends={revokedFriends} />);

    expect(within(dialog).queryByText('English Club')).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: /preview english club with minh/i }),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /profile of minh/i })).toBeInTheDocument();
  });

  it('removes a selected friend scene tag immediately when visibility disappears and keeps hall search scopes separate', async () => {
    const user = userEvent.setup();
    const onTableQueryChange = vi.fn();
    const onFriendQueryChange = vi.fn();
    const props = makeOverlayProps({
      view: 'hall',
      layout: 'desktop',
      selectedRoomId: 'room-english-club',
      selectedFriendId: 'friend-minh',
      onTableQueryChange,
      onFriendQueryChange,
    });
    const { rerender } = render(<HallOverlay {...props} />);

    // Permitted friend name tag is visible in hall scene
    expect(screen.getByTestId('hall-selected-friend-tag')).toHaveTextContent('Minh');

    // Revoking permission removes the scene tag immediately
    rerender(
      <HallOverlay
        {...props}
        friends={SAMPLE_FRIENDS.map((f) =>
          f.userId === 'friend-minh' ? { ...f, canDiscoverTable: false } : f,
        )}
      />,
    );
    expect(screen.queryByTestId('hall-selected-friend-tag')).not.toBeInTheDocument();

    // Hall top search separates Tables vs Friends scopes
    const searchInput = screen.getByRole('searchbox', { name: /find a table or friend/i });
    await user.click(searchInput);
    const friendsScopeBtn = screen.getByRole('button', { name: /search friends|friends/i, pressed: false });
    await user.click(friendsScopeBtn);
    await user.type(searchInput, 'Minh');

    expect(onFriendQueryChange).toHaveBeenLastCalledWith('Minh');
    expect(onTableQueryChange).not.toHaveBeenCalled();
    expect(window.location.search).not.toContain('Minh');
  });

  it('renders pending, error with retry, and empty table discovery states distinctly', async () => {
    const user = userEvent.setup();
    const onRetryTables = vi.fn();
    const props = makeOverlayProps({
      view: 'list',
      tables: [],
      tableDiscovery: { status: 'pending' },
      onRetryTables,
    });
    const { rerender } = render(<HallOverlay {...props} />);
    expect(screen.getByRole('status')).toHaveTextContent(/loading tables/i);

    rerender(
      <HallOverlay
        {...props}
        tableDiscovery={{ status: 'error', errorMessage: "Couldn't load tables." }}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn't load tables/i);
    await user.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetryTables).toHaveBeenCalledTimes(1);

    rerender(<HallOverlay {...props} tableDiscovery={{ status: 'idle' }} tableQuery="zzzz" />);
    expect(screen.getByText(/no matching tables/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /clear filters/i })).toBeInTheDocument();
  });
});

describe('088C HallOverlay — Preview panel, Watch defaults, and edge states', () => {
  it('shows table details, timer, privacy info, mic/cam off, and emits Sit/Watch intents on desktop side panel', async () => {
    const user = userEvent.setup();
    const props = makeOverlayProps({
      view: 'hall',
      layout: 'desktop',
      initialPanel: 'preview',
    });
    render(<HallOverlay {...props} />);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('data-side', 'right');
    expect(within(dialog).getByRole('heading', { name: 'English Club' })).toBeInTheDocument();
    expect(within(dialog).getByText(/languages · public/i)).toBeInTheDocument();
    expect(within(dialog).getByText('3 online · up to 6')).toBeInTheDocument();
    expect(within(dialog).getByText('Focus · 24:38 left')).toBeInTheDocument();
    expect(within(dialog).getByText(/mic and camera start off/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/host sees your name/i)).toBeInTheDocument();

    // Non-host sees viewer count, NEVER viewer names
    expect(within(dialog).getByText(/2 watching/i)).toBeInTheDocument();
    expect(within(dialog).queryByText('Khanh')).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /sit down/i }));
    expect(props.onSit).toHaveBeenCalledWith('room-english-club');

    await user.click(within(dialog).getByRole('button', { name: /watch silently/i }));
    expect(props.onWatch).toHaveBeenCalledWith('room-english-club');
  });

  it('reveals viewer names ONLY to the host and renders phone bottom sheet', () => {
    const props = makeOverlayProps({
      view: 'hall',
      layout: 'phone',
      initialPanel: 'preview',
      preview: {
        status: 'ready',
        roomId: 'room-english-club',
        data: makePreviewData({ isHost: true, viewerCount: 2, viewerNames: ['An', 'Khanh'] }),
      },
    });
    render(<HallOverlay {...props} />);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('data-side', 'bottom');
    expect(within(dialog).getByText(/An, Khanh/)).toBeInTheDocument();
  });

  it('handles preview unavailable, in-progress, room full, last-seat loss, denied, closed, and leave-before-switch', async () => {
    const user = userEvent.setup();
    const baseProps = makeOverlayProps({
      view: 'hall',
      layout: 'desktop',
      initialPanel: 'preview',
    });

    // 1. Unavailable clears stale details
    const { rerender } = render(
      <HallOverlay
        {...baseProps}
        preview={{
          status: 'unavailable',
          roomId: 'room-english-club',
          data: null,
          code: 'PREVIEW_UNAVAILABLE',
          retryable: true,
        }}
      />,
    );
    let dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/preview.*unavailable/i)).toBeInTheDocument();
    expect(within(dialog).queryByText('24:38 left')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /sit down/i })).not.toBeInTheDocument();

    // 2. In-progress locks buttons
    rerender(
      <HallOverlay
        {...baseProps}
        actionState={{ status: 'pending', intent: 'sit', roomId: 'room-english-club' }}
      />,
    );
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/joining english club/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /joining/i })).toBeDisabled();

    // 3. Room full disables Sit, preserves explicit Watch permission
    rerender(
      <HallOverlay
        {...baseProps}
        preview={{
          status: 'ready',
          roomId: 'room-english-club',
          data: makePreviewData({
            join: { allowed: false, code: 'ROOM_FULL' },
            silent: { allowed: true, code: null },
          }),
        }}
        actionState={{ status: 'idle' }}
      />,
    );
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/table is full/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /sit down|table full/i })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: /watch silently/i })).toBeEnabled();

    // 4. Last-seat loss keeps Preview open, announces "That seat was taken", never auto-switches role
    const onWatch = vi.fn();
    rerender(
      <HallOverlay
        {...baseProps}
        onWatch={onWatch}
        preview={{
          status: 'ready',
          roomId: 'room-english-club',
          data: makePreviewData({
            join: { allowed: false, code: 'ROOM_FULL' },
            silent: { allowed: true, code: null },
          }),
        }}
        actionState={{ status: 'last_seat_lost', roomId: 'room-english-club' }}
      />,
    );
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/that seat was taken/i);
    expect(within(dialog).getByRole('button', { name: /other tables/i })).toBeInTheDocument();
    expect(onWatch).not.toHaveBeenCalled();

    // 5. Denied state blocks Sit & Watch
    rerender(
      <HallOverlay
        {...baseProps}
        preview={{
          status: 'ready',
          roomId: 'room-english-club',
          data: makePreviewData({
            join: { allowed: false, code: 'BANNED' },
            silent: { allowed: false, code: 'BANNED' },
          }),
        }}
        actionState={{ status: 'idle' }}
      />,
    );
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/banned|do not have access/i)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /watch silently/i })).not.toBeInTheDocument();

    // 6. Closed state blocks Sit & Watch
    rerender(
      <HallOverlay
        {...baseProps}
        preview={{
          status: 'ready',
          roomId: 'room-english-club',
          data: makePreviewData({
            join: { allowed: false, code: 'ROOM_CLOSED' },
            silent: { allowed: false, code: 'ROOM_CLOSED' },
          }),
        }}
        actionState={{ status: 'idle' }}
      />,
    );
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/table is closed/i)).toBeInTheDocument();

    // 7. Seated elsewhere enforces Leave before switching tables
    const onLeaveCurrentTable = vi.fn();
    const onSit = vi.fn();
    rerender(
      <HallOverlay
        {...baseProps}
        onSit={onSit}
        onLeaveCurrentTable={onLeaveCurrentTable}
        currentSession={{ roomId: 'room-kanji-day', roomTitle: 'Kanji a Day', role: 'seated' }}
        actionState={{ status: 'idle' }}
      />,
    );
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/leave.*before switching tables/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /sit down/i })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: /leave kanji a day/i }));
    expect(onLeaveCurrentTable).toHaveBeenCalledWith('room-kanji-day');
    expect(onSit).not.toHaveBeenCalled();
  });
});

describe('088C HallOverlay — Keyboard shortcuts, focus return, reduced motion, and long names', () => {
  it('supports slash to search, E to preview, Escape to dismiss, and never steals typing', async () => {
    const user = userEvent.setup();
    const props = makeOverlayProps({ view: 'hall', layout: 'desktop' });
    render(<HallOverlay {...props} />);

    const searchInput = screen.getByRole('searchbox', { name: /find a table or friend/i });

    // '/' focuses search when not typing
    fireEvent.keyDown(window, { key: '/' });
    expect(searchInput).toHaveFocus();

    // Typing 'e' inside search input must NOT open Preview
    await user.type(searchInput, 'Eng');
    expect(props.onPreview).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Escape closes search results and keeps focus on search input
    await user.keyboard('{Escape}');
    expect(searchInput).toHaveFocus();

    // Blurring search and pressing E opens Preview for selectedRoomId
    searchInput.blur();
    fireEvent.keyDown(window, { key: 'e', code: 'KeyE' });
    expect(props.onPreview).toHaveBeenCalledWith('room-english-club');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('renders long room, host, and friend names cleanly and exposes reduced-motion state', () => {
    const longTable: HallTableItem = {
      roomId: 'room-long',
      title: 'Comparative Historical Linguistics & Distributed Academic Writing Seminar Room',
      subject: 'Applied Phonetics & Academic Reading',
      onlineCount: 14,
      maxCapacity: 20,
      phase: 'focus',
      remainingText: '48:12 left',
      hostName: 'Alexandria-Montgomery-Fitzwilliam-the-Third',
      visibility: 'public',
    };
    const props = makeOverlayProps({
      view: 'list',
      layout: 'phone',
      reducedMotion: true,
      selectedRoomId: 'room-long',
      tables: [longTable],
    });
    const { container } = render(<HallOverlay {...props} />);

    expect(container.firstElementChild).toHaveAttribute('data-reduced-motion', 'true');
    expect(screen.getByText(longTable.title)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: new RegExp(`preview ${longTable.title}`, 'i') }),
    ).toBeInTheDocument();
  });

  it('stays isolated: no preview imports, no sibling 088A/088B imports, no network requests or env access', () => {
    const featureDir = path.resolve(__dirname, '../../src/features/hall-overlay');
    const files = fs
      .readdirSync(featureDir, { recursive: true })
      .map(String)
      .filter((f) => /\.(ts|tsx)$/.test(f));

    expect(files.length).toBeGreaterThan(0);

    for (const rel of files) {
      const src = fs.readFileSync(path.join(featureDir, rel), 'utf8');
      expect(src).not.toMatch(/docs\/design\/r3\/preview/);
      expect(src).not.toMatch(/from\s+['"][^'"]*features\/(hall|avatar)/);
      expect(src).not.toMatch(/socket\.io-client|lib\/http|lib\/socket|@tanstack\/react-query/);
      expect(src).not.toMatch(/\bfetch\s*\(/);
      expect(src).not.toMatch(/\.env/);
    }
  });
});
