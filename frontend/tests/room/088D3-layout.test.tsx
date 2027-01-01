import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomSeating, RoomSnapshot } from '@nexus/contracts';
import type { HallTableSceneProps } from '../../src/features/hall';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
const mocks = vi.hoisted(() => ({ getHallSeating: vi.fn(), sceneMounts: 0 }));

vi.mock('socket.io-client', () => ({ io: () => pool.io() }));
vi.mock('../../src/services/hallService', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/services/hallService')>(),
  getHallSeating: mocks.getHallSeating,
}));
vi.mock('../../src/features/hall', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/features/hall')>(),
  HallTableScene: function SceneStub(_props: HallTableSceneProps) {
    React.useEffect(() => { mocks.sceneMounts += 1; }, []);
    return <div data-testid="table-scene" />;
  },
}));

import App from '../../src/App';
import { setAccessToken } from '../../src/lib/http';
import { answerJoin, dropAndReturn, emit, installAppStub, ROOM_PATH } from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { fixtureOtherLiveParticipant, fixtureSelfLiveParticipant } from '../helpers/fixtures';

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
const place = { ok: true, tables: [{ roomId: 'room-1', anchorId: 'L1', seats: [] }] };

const panel = () => document.getElementById('room-side-panel')!;
const rail = () => screen.queryByRole('group', { name: 'Chat and questions' });
const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const scene = () => screen.queryByTestId('table-scene');
const draft = () => screen.getByPlaceholderText(/message|share|type/i);

async function enter(
  user: ReturnType<typeof userEvent.setup>,
  { fromHall = true, snapshot = {} as Partial<RoomSnapshot> } = {},
) {
  window.history.pushState(fromHall ? { usr: { view: 'hall' }, key: 'hall', idx: 0 } : null, '', ROOM_PATH);
  render(<App />);
  await enterThroughPreview(user);
  await answerJoin(pool.room, {
    seating, participants: [fixtureSelfLiveParticipant, fixtureOtherLiveParticipant], ...snapshot,
  });
  expect(await screen.findByText('Live Chat')).toBeInTheDocument();
}

async function go(path: string) {
  await act(async () => {
    window.history.pushState({ usr: null, key: path, idx: 1 }, '', path);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  });
}

describe('088D3 layout: the scene takes the study area', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    mocks.sceneMounts = 0;
    mocks.getHallSeating.mockReset().mockResolvedValue(place);
    stub = installAppStub();
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('starts 3D with both columns folded by class, and opens them beside the same scene', async () => {
    const user = userEvent.setup();
    await enter(user);
    await screen.findByTestId('table-scene');
    const field = draft();
    expect(panel()).toHaveClass('lg:hidden');
    expect(button('Show people')).toBeInTheDocument();
    expect(rail()).toBeInTheDocument();

    await user.click(within(rail()!).getByRole('button', { name: /Chat/ }));
    await user.click(button('Show people')!);
    expect(panel()).not.toHaveClass('lg:hidden');
    expect(rail()).not.toBeInTheDocument();
    expect(button('Hide people')).toBeInTheDocument();
    expect(draft()).toBe(field);
    expect(mocks.sceneMounts).toBe(1);
  });

  it('gives 2D its own folds back and remembers the 3D ones', async () => {
    const user = userEvent.setup();
    await enter(user, { fromHall: false });
    await waitFor(() => expect(button('Switch to 3D view')).toBeInTheDocument());
    await user.click(button('Hide people')!);

    await user.click(button('Switch to 3D view')!);
    await user.click(button('Show people')!);
    await user.click(within(rail()!).getByRole('button', { name: /Chat/ }));
    await user.click(button('Switch to 2D view')!);
    expect(button('Show people')).toBeInTheDocument();
    expect(panel()).not.toHaveClass('lg:hidden');

    await user.click(button('Switch to 3D view')!);
    expect(button('Hide people')).toBeInTheDocument();
    expect(panel()).not.toHaveClass('lg:hidden');
  });

  it('keeps every 2D function in reach, with alerts above the scene', async () => {
    const user = userEvent.setup();
    await enter(user, {
      snapshot: {
        participants: [{ ...fixtureSelfLiveParticipant, socketId: 'newer-tab' }, fixtureOtherLiveParticipant],
      },
    });
    const table = await screen.findByTestId('table-scene');
    expect(screen.getByText(/work in your other tab/)).toHaveClass('order-first');
    expect(button('Set goals')).toBeInTheDocument();
    expect(table).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'More' })[0]);
    await user.click(await screen.findByRole('menuitem', { name: 'Room insight' }));
    const insight = await screen.findByRole('dialog', { name: 'Room insight' });
    expect(within(insight).getByText(/Focusing/)).toBeInTheDocument();
    await user.click(within(insight).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(insight).not.toBeInTheDocument());
  });

  it('opens the private study plan from Plan and restores focus after dismissal', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/users/study-plan', {
      status: 200,
      body: { ok: true, plan: {
        version: 1, items: [{ id: 'task-1', text: 'Review graph notes', done: false }], currentId: null,
      } },
    });
    await enter(user, { fromHall: false });
    const opener = screen.getAllByRole('button', { name: 'Plan' })[0];

    for (const dismiss of ['Close', 'Escape', 'Cancel']) {
      await user.click(opener);
      const sheet = await screen.findByRole('dialog', { name: 'My study plan' });
      expect(await within(sheet).findByText('Review graph notes')).toBeInTheDocument();
      expect(screen.getAllByRole('dialog', { hidden: true })).toEqual([sheet]);
      if (dismiss === 'Escape') {
        await user.keyboard('{Escape}');
      } else {
        await user.click(within(sheet).getByRole('button', { name: dismiss }));
      }
      await waitFor(() => expect(sheet).not.toBeInTheDocument());
      await waitFor(() => expect(opener).toHaveFocus());
    }
  });

  it('marks unread chat on the Chat controls until Chat is opened', async () => {
    const user = userEvent.setup();
    await enter(user);
    await screen.findByTestId('table-scene');
    expect(screen.queryByRole('button', { name: /unread/i })).not.toBeInTheDocument();

    await emit(pool.room, 'chat:new', {
      id: 'msg-new', questionId: null, roomId: 'room-1', sessionId: 'session-1', body: 'Over here',
      createdAt: '2027-01-01T10:00:00.000Z', senderUserId: 'user-2', senderName: 'Maya Chen',
      senderAvatarUrl: null, messageType: 'text', clientMessageId: null,
    });
    expect(within(rail()!).getByRole('button', { name: /Chat.*unread/i })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Chat.*unread/i }).length).toBeGreaterThan(1);

    await user.click(within(rail()!).getByRole('button', { name: /Chat/ }));
    expect(screen.queryByRole('button', { name: /unread/i })).not.toBeInTheDocument();
  });

  it.each([
    ['a reconnect', () => dropAndReturn(pool.room, { seating, participants: [fixtureSelfLiveParticipant] })],
    ['the room page showing again', async () => { await go('/dashboard'); await go(ROOM_PATH); }],
  ])('reads the place again after a failure, on %s', async (_name, retry) => {
    mocks.getHallSeating.mockRejectedValueOnce(new Error('offline'));
    await enter(userEvent.setup());
    await waitFor(() => expect(mocks.getHallSeating).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(button('Switch to 3D view')).not.toBeInTheDocument();
    expect(scene()).not.toBeInTheDocument();
    await retry();
    expect(await screen.findByTestId('table-scene')).toBeInTheDocument();
  }, 10_000);
});
