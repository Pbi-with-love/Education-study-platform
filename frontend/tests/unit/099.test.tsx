import { useEffect } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { HallStage, type HallStageProps, type HallTable } from '../../src/features/hall-integration/view';
import { SeatOverflow } from '../../src/features/hall/SeatOverflow';
import { avatarAppearanceSchema } from '@nexus/contracts';

const DEFAULT_APPEARANCE = avatarAppearanceSchema.parse({
  skin: 1, face: 'A', hair: 'Tousled', top: 'Sweater', topColor: 'rust',
  bottom: 'Trousers', bottomColor: 'charcoal', acc: ['Headphones'],
});

const setSeated = vi.hoisted(() => vi.fn());
vi.mock('../../src/features/hall', async (importOriginal) => {
  const hall = await importOriginal<typeof import('../../src/features/hall')>();
  function FakeScene(props: import('../../src/features/hall').HallSceneProps) {
    useEffect(() => {
      const noop = () => {};
      props.onController?.({
        turn: noop, recenter: noop, setJoystick: noop, clearInput: noop, pause: noop, resume: noop,
        setTables: noop, setAvatar: noop, setSeated, goToTable: noop, onFrame: noop,
        onNearestChange: noop, onTablePick: noop,
      });
    }, []);
    return null;
  }
  return { ...hall, HallScene: FakeScene };
});

const roomId = '11111111-1111-4111-8111-111111111111';
const firstLook = { ...DEFAULT_APPEARANCE, skin: 2 as const };
const table: HallTable = {
  roomId, title: 'Graph Sprint', topic: 'Algorithms', description: null, hostName: 'Lan',
  state: 'open', online: 2, capacity: 6, anchorId: 'L1', matches: true,
  seats: [{ seatId: 's01', name: 'Lan', look: firstLook }, { seatId: 's02', name: null, look: null }],
};

function makeProps(overrides: Partial<HallStageProps> = {}): HallStageProps {
  return {
    tables: [table],
    friends: { status: 'ready', list: [] },
    prefs: { status: 'ready', look: DEFAULT_APPEARANCE },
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
    onEditLook: vi.fn(),
    onRetry: vi.fn(),
    onReady: vi.fn(),
    onUnsupported: vi.fn(),
    ...overrides,
  };
}

test('the public panel discloses naming, sits directly, and Friends has no visibility choice', () => {
  const onSit = vi.fn();
  const props = makeProps({
    openRoomId: roomId,
    onSit,
    entryControls: { namedInHall: true, onCancel: vi.fn() },
    preview: {
      status: 'ready', roomId,
      data: {
        roomId, title: table.title, subject: 'Algorithms', visibility: 'public', hostName: 'Lan',
        onlineCount: 2, maxCapacity: 6, phase: 'open', previewEnabled: true, viewerCount: 0,
        isHost: false, join: { allowed: true, code: null }, silent: { allowed: true, code: null },
      },
    },
  });
  const { rerender } = render(<HallStage {...props} panel="preview" />);
  expect(screen.getByText('Table visibility')).toBeInTheDocument();
  expect(screen.getByText(/Signed-in learners can see your name and avatar here in the hall, and friends who follow you back can find your table\./)).toBeInTheDocument();
  expect(screen.getByText(/Everyone in the room, including silent watchers, can see your name when you sit\. Mic and camera start off\./)).toBeInTheDocument();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Sit down' }));
  expect(onSit).toHaveBeenCalledWith(roomId);
  rerender(<HallStage {...props} panel="friends" />);
  expect(screen.queryByRole('combobox', { name: 'My table visibility' })).not.toBeInTheDocument();
});

test('the scene receives each seat look and a change to the same chair', async () => {
  const props = makeProps();
  const { rerender } = render(<HallStage {...props} />);
  await waitFor(() => expect(setSeated).toHaveBeenLastCalledWith([
    { anchorId: 'L1', chair: 0, look: expect.objectContaining({ skin: 2 }) },
    { anchorId: 'L1', chair: 1, look: null },
  ]));
  const look = { ...firstLook, skin: 3 as const };
  rerender(<HallStage {...props} tables={[{ ...table, seats: [{ seatId: 's01', name: 'Lan', look }] }]} />);
  expect(setSeated).toHaveBeenLastCalledWith([
    { anchorId: 'L1', chair: 0, look: expect.objectContaining({ skin: 3 }) },
  ]);
});

test('the overflow label handles singular and plural', () => {
  const view = render(<SeatOverflow count={1} />);
  expect(screen.getByText('1 more person')).toBeInTheDocument();
  view.rerender(<SeatOverflow count={2} />);
  expect(screen.getByText('2 more people')).toBeInTheDocument();
});
