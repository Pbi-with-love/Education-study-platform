import { useEffect } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { HallStage, type HallStageProps, type HallTable } from '../../src/features/hall-integration/view';
import { SeatOverflow } from '../../src/features/hall/SeatOverflow';
import { avatarAppearanceSchema } from '@nexus/contracts';
import probes from '../fixtures/096/probes.json';
import { seatedDrawLimits } from '../../src/features/hall/drawnSeats';
import type { HallAvatarAppearance } from '../../src/features/hall/types';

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


test('the hall reuses out-of-view avatars by look, caps spares and disposes them at teardown', async () => {
  vi.resetModules();
  const three = await vi.importActual<typeof import('three')>('three');
  const { detail, simple } = seatedDrawLimits(375, 'hall', true);
  const limit = detail + simple;
  const frustum = vi.spyOn(three.Frustum.prototype, 'intersectsSphere').mockReturnValue(true);
  let frame: (() => void) | null = null;
  let now = 1000;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('WebGLRenderingContext', function FakeGL() {});
  vi.doMock('three', () => ({
    ...three,
    WebGLRenderer: class {
      shadowMap = { enabled: false, type: 0 };
      info = { autoReset: true, render: { calls: 0, triangles: 0 }, reset() {} };
      setPixelRatio() {}
      setSize() {}
      setAnimationLoop(callback: (() => void) | null) { frame = callback; }
      async compileAsync() {}
      render() {}
      dispose() {}
      getContext() { return { isContextLost: () => false, getExtension: () => null }; }
    },
  }));
  vi.doMock('../../src/features/hall/worldLoader', () => ({
    ensureCustomToneMapping: () => {},
    loadHallWorld: async () => ({
      places: {
        ...probes,
        lamps: [], sign: [], plants: [], props: {},
        tables: { L1: [0, -6] },
        solids: [[0, -6, 1.24, 0.6]],
        seats: { L1: Array.from({ length: 10 }, (_, chair) => [chair / 8, -6, 0]) },
      },
      crowd: { show: vi.fn(), setCasters: vi.fn() },
      probeAt: () => ({}), cull: () => {}, hidePlants: () => {}, dispose: () => {},
    }),
  }));
  const makeAvatar = (look: HallAvatarAppearance) => ({
    look,
    root: new three.Group(),
    mesh: { castShadow: true, frustumCulled: false, boundingSphere: null, computeBoundingSphere: vi.fn(), skeleton: { dispose: vi.fn() } },
    mixer: { update: vi.fn() },
    play: vi.fn(), stride: vi.fn(), light: vi.fn(), lod: vi.fn(), dispose: vi.fn(),
  });
  const created: ReturnType<typeof makeAvatar>[] = [];
  const seated = () => created.slice(1);
  const allocated = () => seated().filter(avatar => avatar.dispose.mock.calls.length === 0);
  let peak = 0;
  vi.doMock('../../src/features/hall/avatarLoader', () => ({
    loadAvatarFactory: async () => ({
      createAvatar: (look: HallAvatarAppearance) => {
        const avatar = makeAvatar(look);
        created.push(avatar);
        peak = Math.max(peak, allocated().length);
        return avatar;
      },
      dispose: () => {},
    }),
  }));
  vi.doMock('../../src/features/hall/effects', () => {
    const mesh = () => new three.InstancedMesh(new three.BufferGeometry(), new three.MeshBasicMaterial(), 28);
    return {
      createContactShadow: mesh, createLampHalos: mesh, createSunShafts: mesh, createTargetRing: mesh,
      createHallLabels: async () => mesh(),
    };
  });
  vi.doMock('../../src/features/hall/navigation', () => ({
    createHallNavigation: () => ({ free: () => true, isCameraClear: () => true }),
  }));

  let runtime: Awaited<ReturnType<typeof import('../../src/features/hall/sceneRuntime').createHallRuntime>> | undefined;
  try {
    const { createHallRuntime } = await import('../../src/features/hall/sceneRuntime');
    const stage = document.createElement('div');
    Object.defineProperties(stage, { clientWidth: { value: 375 }, clientHeight: { value: 812 } });
    runtime = await createHallRuntime({ canvas: document.createElement('canvas'), stage, onPhaseChange: vi.fn() });
    runtime.setReducedMotion(true);
    runtime.start();
    const turn = (angle: number) => {
      runtime!.turn(angle);
      now += 16;
      frame!();
    };

    const seat = { anchorId: 'L1', chair: 0, look: firstLook };
    runtime.setSeated!([seat]);
    const [first] = seated();
    expect(first.root.visible).toBe(true);
    frustum.mockReturnValue(false);
    turn(Math.PI);
    expect(first.root.visible).toBe(false);
    expect(first.dispose).not.toHaveBeenCalled();
    frustum.mockReturnValue(true);
    turn(-Math.PI);
    expect(first.root.visible).toBe(true);
    expect(seated()).toHaveLength(1);
    expect(first.dispose).not.toHaveBeenCalled();

    const changed = { ...firstLook, skin: 3 };
    runtime.setSeated!([{ ...seat, look: changed }]);
    expect(seated()).toHaveLength(2);
    const replacement = seated()[1];
    expect(replacement.look).toEqual(changed);
    expect(replacement.root.visible).toBe(true);
    expect(replacement.root.position.equals(first.root.position)).toBe(true);
    expect(first.root.visible).toBe(false);

    const full = Array.from({ length: 10 }, (_, chair) => ({
      ...seat,
      chair,
      look: { ...changed, skin: 1 + chair % 5, face: chair < 5 ? 'B' as const : 'C' as const },
    }));
    runtime.setSeated!(full);
    expect(allocated()).toHaveLength(limit);
    expect(peak).toBe(limit);

    frustum.mockImplementation(sphere => sphere.center.x === 0);
    turn(Math.PI / 2);
    expect(allocated().filter(avatar => avatar.root.visible)).toHaveLength(1);
    expect(allocated()).toHaveLength(limit);
    const beforeTeardown = [...seated()];
    runtime.dispose();
    for (const avatar of beforeTeardown) {
      expect(avatar.dispose).toHaveBeenCalledTimes(1);
      expect(avatar.mesh.skeleton.dispose).toHaveBeenCalledTimes(1);
    }
  } finally {
    runtime?.dispose();
    frustum.mockRestore();
    clock.mockRestore();
    vi.unstubAllGlobals();
    vi.doUnmock('three');
    vi.doUnmock('../../src/features/hall/worldLoader');
    vi.doUnmock('../../src/features/hall/avatarLoader');
    vi.doUnmock('../../src/features/hall/effects');
    vi.doUnmock('../../src/features/hall/navigation');
  }
});
