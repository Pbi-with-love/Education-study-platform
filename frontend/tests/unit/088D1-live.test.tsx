import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HallOverlay, type HallOverlayProps } from '../../src/features/hall-overlay';
import { setAccessToken } from '../../src/lib/http';
import { resolveScenarioPreset, SYNTHETIC_TABLES } from '../fixtures/088C/sampleData';
import { installAppStub, renderAt } from '../helpers/app';
import { createFakeSocket } from '../helpers/fake-socket';
import { fixtureLobby } from '../helpers/fixtures';

const socket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => socket }));

// Keep the real route, overlay and data hooks. The scene itself requires WebGL.
vi.mock('../../src/features/hall/sceneRuntime', () => ({
  createHallRuntime: async () => {
    const noop = () => {};
    return {
      start: noop, pause: noop, resume: noop, dispose: noop,
      setKey: noop, clearInput: noop, setJoystick: noop, turn: noop, recenter: noop,
      walkToClientPoint: () => false, setTables: noop, setAvatar: noop, setSeated: noop,
      goToTable: noop, onFrame: noop, onTablePick: noop, onNearestChange: noop,
      setReducedMotion: noop, getSnapshot: () => ({ phase: 'ready' }),
      projectFloorPoint: () => ({ x: 0, y: 0, visible: false }),
    };
  },
}));

const originalEmit = socket.emit.getMockImplementation()!;
socket.emit.mockImplementation((event: string, ...args: unknown[]) => {
  if (event === 'hall:sync') {
    const ack = args.at(-1) as (result: unknown) => void;
    queueMicrotask(() => ack({
      ok: true, data: { epoch: 'live', revisions: { tables: 1, friends: 1, preferences: 1 } },
    }));
  }
  return originalEmit(event, ...args);
});

describe('088D1 live search and Friends', () => {
  let api: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    socket.reset();
    localStorage.clear();
    window.scrollTo = vi.fn();
    api = installAppStub();
    api.setRoute('GET', '/api/rooms?*', { status: 200, body: fixtureLobby });
    api.setRoute('GET', '/api/rooms/hall-rooms', {
      status: 200, body: { ok: true, rooms: fixtureLobby.publicRooms },
    });
    const now = Date.now();
    api.setRoute('GET', '/api/social/friends', {
      status: 200,
      body: {
        ok: true,
        stamp: {
          epoch: 'live',
          revision: 1,
          serverTime: new Date(now).toISOString(),
          validUntil: new Date(now + 30_000).toISOString(),
        },
        friends: [{
          userId: '22222222-2222-4222-8222-222222222222',
          displayName: 'Maya',
          table: { roomId: '11111111-1111-4111-8111-111111111111', title: 'Graph Sprint' },
        }],
      },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    api.restore();
  });

  it('keeps spaces typed one key at a time in both views and trims only the request', async () => {
    const user = userEvent.setup();
    const query = () => new URLSearchParams(location.search).get('q');
    const wrote = (word: string) => api.calls.some(({ path }) => {
      const url = new URL(path, location.origin);
      return url.pathname === '/api/rooms' && url.searchParams.get('q') === word;
    });
    renderAt('/explore');
    const listSearch = await screen.findByRole('textbox', { name: /Search topics or rooms/ });
    await user.click(listSearch);
    await user.keyboard('Live ');
    expect(listSearch).toHaveValue('Live ');
    expect(query()).toBe('Live ');

    await user.click(screen.getByRole('button', { name: '3D hall' }));
    const hallSearch = await screen.findByRole('searchbox', { name: 'Find a table or friend' });
    expect(hallSearch).toHaveValue('Live ');
    await user.click(hallSearch);
    await user.keyboard('Hall ');
    expect(hallSearch).toHaveValue('Live Hall ');
    await user.keyboard('Desk 01');
    expect(query()).toBe('Live Hall Desk 01');
    await waitFor(() => expect(wrote('Live Hall Desk 01')).toBe(true));

    await user.clear(hallSearch);
    await user.keyboard('  x ');
    expect(hallSearch).toHaveValue('  x ');
    expect(query()).toBe('  x ');
    await waitFor(() => expect(wrote('x')).toBe(true));
    expect(wrote('  x ')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'List view' }));
    expect(await screen.findByRole('textbox', { name: /Search topics or rooms/ })).toHaveValue('  x ');
  });

  it('keeps a friend’s name but says their location cannot be checked when the backend disconnects', async () => {
    const user = userEvent.setup();
    renderAt('/explore?view=hall');
    await user.click(await screen.findByRole('button', { name: 'Friends', exact: true }));
    const dialog = screen.getByRole('dialog', { name: 'Friends' });
    expect(await within(dialog).findByRole('button', { name: 'Preview Graph Sprint with Maya' })).toBeVisible();

    act(() => {
      socket.connected = false;
      socket.trigger('disconnect', 'transport close');
    });

    expect(within(dialog).getByText('Maya')).toBeVisible();
    expect(within(dialog).getByText('Location can’t be checked right now.')).toBeVisible();
    expect(within(dialog).queryByText('Table not shared')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Preview Graph Sprint/ })).not.toBeInTheDocument();
  });
});

const table = { ...SYNTHETIC_TABLES[0], onlineCount: 0, maxCapacity: 2 };
const preset = resolveScenarioPreset('seated', table.roomId, [table]);

function overlayProps(): HallOverlayProps {
  return {
    ...preset,
    view: 'hall',
    layout: 'desktop',
    sceneSlot: null,
    selectedRoomId: table.roomId,
    tables: [table],
    friends: [],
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
  };
}

it('shows only Public in the Preview subtitle when a room has no topic', async () => {
  const props = overlayProps();
  if (props.preview.status !== 'ready') throw new Error('Expected a ready Preview');
  render(<HallOverlay {...props} preview={{ ...props.preview, data: { ...props.preview.data, subject: '' } }} />);
  await userEvent.setup().click(screen.getByRole('button', { name: 'Preview', exact: true }));
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription('Public');
});

it('shows just one occupancy line in the tag of a verified empty room', () => {
  render(<HallOverlay {...overlayProps()} selectedTableSeats={[]} />);
  expect(screen.getByText('0 online · up to 2')).toBeVisible();
  expect(screen.queryByText('No one here yet · up to 2')).not.toBeInTheDocument();
});
