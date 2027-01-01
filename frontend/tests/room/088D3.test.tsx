import React from 'react';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnchorId, RoomSeating } from '@nexus/contracts';
import type { HallTableSceneProps } from '../../src/features/hall';
import type {
  MediaRemoteTrackPublication,
  MediaRoomConnection,
  MediaRoomEventMap,
} from '../../src/features/room/media/livekitAdapter';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();

const mocks = vi.hoisted(() => ({
  getHallSeating: vi.fn(),
  sceneProps: [] as HallTableSceneProps[],
  sceneMounts: 0,
  sceneUnmounts: 0,
  adapters: 0,
}));

function fakeAdapter(kind: 'av' | 'data'): MediaRoomConnection {
  mocks.adapters += 1;
  const listeners = new Map<keyof MediaRoomEventMap, Set<(...args: unknown[]) => void>>();
  const emitMedia = (event: keyof MediaRoomEventMap, ...args: unknown[]) => {
    for (const listener of [...(listeners.get(event) ?? [])]) listener(...args);
  };
  let camera: MediaRemoteTrackPublication = {
    participantIdentity: 'user-2', trackSid: 'pub-cam', kind: 'video', source: 'camera',
    isSubscribed: false, mediaStreamTrack: null,
  };
  return {
    kind,
    canPlaybackAudio: true,
    permissions: { canSubscribe: true, canPublish: true },
    async connect() { emitMedia('connected'); },
    async disconnect() {},
    async publishTrack() {},
    async unpublishTrack() {},
    async unpublishAllLocalTracks() {},
    setSubscribed(identity: string, sid: string, subscribed: boolean) {
      if (!subscribed || identity !== 'user-2' || sid !== 'pub-cam' || camera.isSubscribed) return;
      const track = {
        id: 'remote-cam', kind: 'video', enabled: true, readyState: 'live',
        stop: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
      } as unknown as MediaStreamTrack;
      camera = { ...camera, isSubscribed: true, mediaStreamTrack: track };
      emitMedia('trackSubscribed', camera);
    },
    getRemotePublications: () => (kind === 'av' ? [camera] : []),
    async startAudio() {},
    stopRetries() {},
    on(event: keyof MediaRoomEventMap, listener: (...args: unknown[]) => void) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set.add(listener));
      return () => { set.delete(listener); };
    },
    dispose() { listeners.clear(); },
  } as unknown as MediaRoomConnection;
}

vi.mock('socket.io-client', () => ({ io: () => pool.io() }));
vi.mock('../../src/features/room/media/livekitAdapter', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/features/room/media/livekitAdapter')>(),
  createLiveKitRoomAdapter: fakeAdapter,
}));
vi.mock('../../src/services/hallService', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/services/hallService')>(),
  getHallSeating: mocks.getHallSeating,
}));
vi.mock('../../src/features/hall', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/features/hall')>(),
  HallTableScene: function SceneStub(props: HallTableSceneProps) {
    mocks.sceneProps.push(props);
    React.useEffect(() => {
      mocks.sceneMounts += 1;
      return () => { mocks.sceneUnmounts += 1; };
    }, []);
    return <div data-testid="table-scene" />;
  },
}));

import { setAccessToken } from '../../src/lib/http';
import { answerJoin, emit, installAppStub, ROOM_PATH, runningTimer, sent } from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { fixtureOtherLiveParticipant, fixtureSelfLiveParticipant } from '../helpers/fixtures';

const appearance = {
  skin: 2, face: 'A', hair: 'Tousled', hairColor: 'hair_chest', top: 'Sweater',
  topColor: 'rust', bottom: 'Trousers', bottomColor: 'charcoal', acc: [],
} as const;

function seatingOf(mine: string, other = 's02'): RoomSeating {
  const look = { catalogVersion: 1, revision: 1, appearance: { ...appearance, acc: [] } };
  return {
    roomId: 'room-1',
    sessionId: 'session-1',
    seatRevision: 1,
    seats: [
      { seatId: mine, userId: 'user-1', connected: true, look },
      { seatId: other, userId: 'user-2', connected: true, look },
    ],
  } as unknown as RoomSeating;
}

function placedAt(anchorId: AnchorId | null) {
  mocks.getHallSeating.mockResolvedValue({
    ok: true,
    tables: [{ roomId: 'room-1', anchorId, seats: [] }],
  });
}

const to3d = () => screen.queryByRole('button', { name: 'Switch to 3D view' });
const to2d = () => screen.queryByRole('button', { name: 'Switch to 2D view' });
const scene = () => screen.queryByTestId('table-scene');
const HALL_STATE = { usr: { view: 'hall' }, key: 'from-hall', idx: 0 };

/** Preview -> in the room. `fromHall`: the history entry the hall pushes (088D2). */
async function enter(
  user: ReturnType<typeof userEvent.setup>,
  { fromHall = false, silent = false, seating = seatingOf('s01') as RoomSeating | null } = {},
) {
  if (fromHall) window.history.pushState(HALL_STATE, '', ROOM_PATH);
  else window.history.pushState(null, '', ROOM_PATH);
  const { default: App } = await import('../../src/App');
  const { render } = await import('@testing-library/react');
  const view = render(<App />);
  await enterThroughPreview(user, { silent });
  await answerJoin(pool.room, {
    isLurker: silent,
    seating: silent ? null : seating,
    timer: runningTimer(),
    participants: silent
      ? [{ ...fixtureOtherLiveParticipant, role: 'host' }]
      : [fixtureSelfLiveParticipant, fixtureOtherLiveParticipant],
  });
  expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  return view;
}

describe('088D3 seated scene inside the live room', () => {
  let stub: ReturnType<typeof installAppStub>;
  const getUserMedia = vi.fn();

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    mocks.sceneProps.length = 0;
    mocks.sceneMounts = 0;
    mocks.sceneUnmounts = 0;
    mocks.adapters = 0;
    mocks.getHallSeating.mockReset();
    placedAt('L1');
    getUserMedia.mockReset();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
    stub = installAppStub();
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
    vi.unstubAllGlobals();
  });

  it('opens in 2D, swaps only the stage, and keeps draft, timer, seat and subscriptions', async () => {
    const user = userEvent.setup();
    await enter(user);
    await waitFor(() => expect(to3d()).toBeInTheDocument());
    expect(scene()).not.toBeInTheDocument();
    expect(screen.getByText('Room insight')).toBeInTheDocument();

    const draft = screen.getByPlaceholderText(/message|share|type/i);
    await user.type(draft, 'half a thought');
    const clock = screen.getByText(/^2[45]:\d\d$/);
    const sockets = pool.all.length;
    const subscriptions = pool.room.on.mock.calls.length;
    const joins = sent(pool.room, 'room:join').length;
    const requests = stub.calls.filter((call) => call.method === 'POST').length;

    for (const pass of [1, 2]) {
      await user.click(to3d()!);
      expect(scene()).toBeInTheDocument();
      expect(screen.queryByText('Room insight')).not.toBeInTheDocument();
      expect(screen.getByText('Study together')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Leave room' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Pause Pomodoro' })).toBeInTheDocument();
      await user.click(to2d()!);
      expect(scene()).not.toBeInTheDocument();
      expect(mocks.sceneMounts).toBe(pass);
      expect(mocks.sceneUnmounts).toBe(pass);
    }

    expect(screen.getByPlaceholderText(/message|share|type/i)).toBe(draft);
    expect(draft).toHaveValue('half a thought');
    expect(clock).toBeInTheDocument();
    expect(pool.all.length).toBe(sockets);
    expect(pool.room.on.mock.calls.length).toBe(subscriptions);
    expect(sent(pool.room, 'room:join')).toHaveLength(joins);
    expect(stub.calls.filter((call) => call.method === 'POST')).toHaveLength(requests);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('opens in 3D from the hall and gives the scene the authorized seating and its anchor', async () => {
    placedAt('L3');
    await enter(userEvent.setup(), { fromHall: true });
    expect(await screen.findByTestId('table-scene')).toBeInTheDocument();
    expect(mocks.sceneProps.at(-1)).toMatchObject({
      anchorId: 'L3', title: 'DSA - Graph Sprint', seating: seatingOf('s01'), reducedMotion: false,
    });
    expect(mocks.sceneMounts - mocks.sceneUnmounts).toBe(1);
    expect(mocks.getHallSeating.mock.calls[0][0]).toEqual(['room-1']);
  });

  it('keeps the chosen view after leaving the room page and coming back', async () => {
    const user = userEvent.setup();
    await enter(user, { fromHall: true });
    await screen.findByTestId('table-scene');
    await user.click(to2d()!);
    await act(async () => {
      window.history.pushState({ usr: null, key: 'elsewhere', idx: 1 }, '', '/dashboard');
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    });
    await waitFor(() => expect(screen.getByRole('region', { name: 'Active study room bar' })).toBeInTheDocument());
    expect(scene()).not.toBeInTheDocument();
    await act(async () => {
      window.history.pushState(HALL_STATE, '', ROOM_PATH);
      window.dispatchEvent(new PopStateEvent('popstate', { state: HALL_STATE }));
    });
    await waitFor(() => expect(to3d()).toBeInTheDocument());
    expect(scene()).not.toBeInTheDocument();
  });

  it('mounts no scene while the room page is not the current page', async () => {
    const user = userEvent.setup();
    await enter(user, { fromHall: true });
    await screen.findByTestId('table-scene');
    await act(async () => {
      window.history.pushState({ usr: null, key: 'elsewhere', idx: 1 }, '', '/dashboard');
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    });
    await waitFor(() => expect(scene()).not.toBeInTheDocument());
  });

  it('gives a watcher the 2D room only, and asks for no place or looks', async () => {
    await enter(userEvent.setup(), { fromHall: true, silent: true });
    expect(to3d()).not.toBeInTheDocument();
    expect(to2d()).not.toBeInTheDocument();
    expect(scene()).not.toBeInTheDocument();
    expect(mocks.getHallSeating).not.toHaveBeenCalled();
  });

  it.each([
    ['the table has no place', () => placedAt(null)],
    ['the room is not in the answer', () => mocks.getHallSeating.mockResolvedValue({ ok: true, tables: [] })],
    ['the place cannot be read', () => mocks.getHallSeating.mockRejectedValue(new Error('offline'))],
  ])('stays 2D when %s', async (_name, arrange) => {
    arrange();
    await enter(userEvent.setup(), { fromHall: true });
    await waitFor(() => expect(mocks.getHallSeating).toHaveBeenCalled());
    await act(async () => {});
    expect(to3d()).not.toBeInTheDocument();
    expect(scene()).not.toBeInTheDocument();
    expect(screen.getByText('Room insight')).toBeInTheDocument();
  });

  it('shows 3D and counts the learner beyond the tenth chair', async () => {
    await enter(userEvent.setup(), { fromHall: true, seating: seatingOf('s11') });
    expect(await screen.findByTestId('table-scene')).toBeInTheDocument();
    expect(screen.getByText('1 more person')).toBeInTheDocument();
    expect(screen.getAllByText(/Maya Chen/).length).toBeGreaterThan(0);
  });

  it('shows 3D to a drawn seat when someone else sits beyond the drawn chairs', async () => {
    await enter(userEvent.setup(), { fromHall: true, seating: seatingOf('s10', 's11') });
    expect(await screen.findByTestId('table-scene')).toBeInTheDocument();
    expect(screen.getAllByText(/Maya Chen/).length).toBeGreaterThan(0);
  });

  it.each(['context-lost', 'error', 'unsupported'] as const)(
    'returns to 2D in place on %s, keeping focus and the draft',
    async (phase) => {
      const user = userEvent.setup();
      await enter(user);
      await waitFor(() => expect(to3d()).toBeInTheDocument());
      const draft = screen.getByPlaceholderText(/message|share|type/i);
      await user.type(draft, 'keep me');
      const toggle = to3d()!;
      await user.click(toggle);
      draft.focus();
      act(() => mocks.sceneProps.at(-1)!.onPhaseChange(phase));
      expect(scene()).not.toBeInTheDocument();
      expect(draft).toHaveFocus();
      expect(draft).toHaveValue('keep me');
      expect(to3d()).toBe(toggle);
      expect(screen.getByText(/3D (view|isn't)/)).toBeInTheDocument();
      // The learner can ask again, and the old message goes.
      await user.click(toggle);
      expect(scene()).toBeInTheDocument();
      expect(screen.queryByText(/3D (view|isn't)/)).not.toBeInTheDocument();
    },
  );

  it('keeps the scene still under reduced motion', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce') || query.includes('min-width'),
      media: query,
      addEventListener: () => {}, removeEventListener: () => {},
      addListener: () => {}, removeListener: () => {},
    }));
    await enter(userEvent.setup(), { fromHall: true });
    await screen.findByTestId('table-scene');
    expect(mocks.sceneProps.at(-1)!.reducedMotion).toBe(true);
  });

  it('keeps the call and its video element through two switches', async () => {
    const user = userEvent.setup();
    await enter(user);
    await user.click(await screen.findByRole('button', { name: 'Join video' }));
    await waitFor(() => expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true));
    await act(async () => {
      pool.room.answerAck('media:join', {
        ok: true,
        data: {
          url: 'ws://127.0.0.1:7880', token: 'lk-token', expiresAt: '2027-12-30T23:59:59.000Z',
          grantId: '22222222-2222-4222-8222-222222222221', mediaEpoch: 1,
        },
      });
    });
    await emit(pool.room, 'media:state', {
      roomId: 'room-1', sessionId: 'session-1', mediaEpoch: 1, userId: 'user-2',
      identity: 'user-2', sources: ['camera'], revision: 1,
    });
    const video = await screen.findByLabelText('Maya Chen camera');
    const adapters = mocks.adapters;
    const mediaJoins = sent(pool.room, 'media:join').length;

    await waitFor(() => expect(to3d()).toBeInTheDocument());
    for (let pass = 0; pass < 2; pass += 1) {
      await user.click(to3d()!);
      await user.click(to2d()!);
    }

    expect(screen.getByLabelText('Maya Chen camera')).toBe(video);
    expect(screen.getByRole('button', { name: 'Leave call' })).toBeInTheDocument();
    expect(mocks.adapters).toBe(adapters);
    expect(sent(pool.room, 'media:join')).toHaveLength(mediaJoins);
    expect(sent(pool.room, 'media:leave')).toHaveLength(0);
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});
