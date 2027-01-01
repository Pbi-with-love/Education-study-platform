import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomSeating, RoomSnapshot } from '@nexus/contracts';
import type { HallTableSceneProps } from '../../src/features/hall';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
const mocks = vi.hoisted(() => ({
  getHallSeating: vi.fn(),
  onPhaseChange: undefined as HallTableSceneProps['onPhaseChange'] | undefined,
}));

vi.mock('socket.io-client', () => ({ io: () => pool.io() }));
vi.mock('../../src/services/hallService', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/services/hallService')>(),
  getHallSeating: mocks.getHallSeating,
}));
vi.mock('../../src/features/hall', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/features/hall')>(),
  HallTableScene: function SceneStub({ onPhaseChange }: HallTableSceneProps) {
    mocks.onPhaseChange = onPhaseChange;
    return <div data-testid="table-scene" />;
  },
}));

import App from '../../src/App';
import { setAccessToken } from '../../src/lib/http';
import { answerJoin, dropAndReturn, emit, installAppStub, ROOM_PATH } from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { fixtureOtherLiveParticipant, fixtureSelfLiveParticipant, fixtureSnapshot } from '../helpers/fixtures';

const look = {
  catalogVersion: 1,
  revision: 1,
  appearance: {
    skin: 2, face: 'A', hair: 'Tousled', hairColor: 'hair_chest', top: 'Sweater',
    topColor: 'rust', bottom: 'Trousers', bottomColor: 'charcoal', acc: [],
  },
};
const seating = {
  roomId: 'room-1',
  sessionId: 'session-1',
  seatRevision: 1,
  seats: [{ seatId: 's01', userId: 'user-1', connected: true, look }],
} as unknown as RoomSeating;
const seatedSnapshot = { seating, participants: [fixtureSelfLiveParticipant, fixtureOtherLiveParticipant] };
const place = { ok: true, tables: [{ roomId: 'room-1', anchorId: 'L1', seats: [] }] };

const panel = () => document.getElementById('room-side-panel')!;
const rail = () => screen.queryByRole('group', { name: 'Chat and questions' });
const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const scene = () => screen.queryByTestId('table-scene');
const draft = () => screen.getByPlaceholderText(/message|share|type/i);

async function enter(user: ReturnType<typeof userEvent.setup>, snapshot: Partial<RoomSnapshot> = {}) {
  window.history.pushState({ usr: { view: 'hall' }, key: 'hall', idx: 0 }, '', ROOM_PATH);
  render(<App />);
  await enterThroughPreview(user);
  await answerJoin(pool.room, { ...seatedSnapshot, ...snapshot });
  expect(await screen.findByText('Live Chat')).toBeInTheDocument();
}

async function go(path: string) {
  await act(async () => {
    window.history.pushState({ usr: null, key: path, idx: 1 }, '', path);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  });
}

describe('088F seated room finishing behavior', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    mocks.onPhaseChange = undefined;
    mocks.getHallSeating.mockReset().mockResolvedValue(place);
    stub = installAppStub();
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  async function disconnect() {
    await act(async () => {
      pool.room.connected = false;
      pool.room.trigger('disconnect', 'transport close');
    });
    expect(scene()).not.toBeInTheDocument();
  }

  it('keeps desktop chat open and focused when 3D returns during a draft', async () => {
    const user = userEvent.setup();
    await enter(user);
    await screen.findByTestId('table-scene');
    expect(panel()).toHaveClass('lg:hidden');

    await disconnect();
    expect(panel()).not.toHaveClass('lg:hidden');
    const field = draft();
    await user.type(field, 'keep writing');
    await answerJoin(pool.room, seatedSnapshot);

    expect(await screen.findByTestId('table-scene')).toBeInTheDocument();
    expect(panel()).not.toHaveClass('lg:hidden');
    expect(field).toHaveFocus();
    expect(field).toHaveValue('keep writing');
  });

  it('moves focus from the folded rail to the Chat tab after context loss', async () => {
    await enter(userEvent.setup());
    await screen.findByTestId('table-scene');
    const railButton = within(rail()!).getByRole('button', { name: 'Questions' });
    railButton.focus();

    act(() => mocks.onPhaseChange?.('context-lost'));

    expect(railButton).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Chat' })).toHaveFocus();
  });

  it('moves focus from the stage toggle to the room title on disconnect', async () => {
    await enter(userEvent.setup());
    await screen.findByTestId('table-scene');
    const toggle = screen.getByRole('button', { name: 'Switch to 2D view' });
    toggle.focus();

    await disconnect();

    expect(toggle).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'DSA - Graph Sprint' })).toHaveFocus();
  });

  it.each(['2027-01-01T09:59:00.000Z', '2027-01-01T10:00:00.000Z'])(
    'keeps the previous message at %s read when the newest seen message is deleted',
    async (createdAt) => {
      const older = { ...fixtureSnapshot.messages[0], createdAt };
      const newer = { ...older, id: 'msg-2', body: 'Already seen', createdAt: '2027-01-01T10:00:00.000Z' };
      await enter(userEvent.setup(), { messages: [older, newer] });
      await screen.findByTestId('table-scene');

      await emit(pool.room, 'message:deleted', { roomId: 'room-1', messageId: newer.id });

      expect(screen.queryByRole('button', { name: /chat.*unread/i })).not.toBeInTheDocument();

      await emit(pool.room, 'chat:new', {
        ...newer, id: 'msg-3', body: 'A new message',
        roomId: 'room-1', sessionId: 'session-1', clientMessageId: null,
      });
      expect(within(rail()!).getByRole('button', { name: /chat.*unread/i })).toBeInTheDocument();
    },
  );

  it.each([
    ['reconnect', () => dropAndReturn(pool.room, seatedSnapshot)],
    ['the room page becoming active again', async () => { await go('/dashboard'); await go(ROOM_PATH); }],
    ['the browser tab becoming visible again', async () => {
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      try {
        await act(async () => document.dispatchEvent(new Event('visibilitychange')));
        expect(mocks.getHallSeating).toHaveBeenCalledTimes(1);
        visibility.mockReturnValue('visible');
        await act(async () => document.dispatchEvent(new Event('visibilitychange')));
      } finally {
        visibility.mockRestore();
      }
    }],
  ])('reads an unplaced room again on %s', async (_name, retry) => {
    mocks.getHallSeating.mockResolvedValueOnce({
      ...place, tables: [{ roomId: 'room-1', anchorId: null, seats: [] }],
    });
    await enter(userEvent.setup());
    expect(mocks.getHallSeating).toHaveBeenCalledTimes(1);
    expect(scene()).not.toBeInTheDocument();

    await retry();

    expect(await screen.findByTestId('table-scene')).toBeInTheDocument();
  }, 10_000);

  it('offers a 3D-only shortcut that moves focus to the goals and timer controls', async () => {
    const user = userEvent.setup();
    await enter(user);
    await screen.findByTestId('table-scene');
    await user.click(screen.getAllByRole('button', { name: 'More' })[0]!);
    await user.click(await screen.findByRole('menuitem', { name: 'Goals and timer' }));

    await waitFor(() => {
      const focused = document.activeElement;
      const goals = screen.getByRole('button', { name: 'Set goals' });
      expect(focused === goals || focused?.contains(goals)).toBe(true);
      expect(focused).not.toBe(document.body);
    });

    await user.click(button('Switch to 2D view')!);
    await user.click(screen.getAllByRole('button', { name: 'More' })[0]!);
    expect(screen.queryByRole('menuitem', { name: 'Goals and timer' })).not.toBeInTheDocument();
  });
  it('shows the desktop room topic once next to the people count', async () => {
    await enter(userEvent.setup());
    const header = screen.getByRole('heading', { name: 'DSA - Graph Sprint' }).closest('header')!;
    const topic = within(header).getByText('Algorithms');
    expect(topic).toHaveAttribute('title', 'Algorithms');
    expect(topic).toHaveClass('truncate');
    expect(topic.parentElement).toHaveTextContent('2 online');
  });

});
