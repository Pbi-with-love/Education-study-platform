import probes from '../fixtures/096/probes.json';
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AvatarAppearance } from '@nexus/contracts';
import { HallStage, type HallStageProps, type HallTable } from '../../src/features/hall-integration/view';
import type { HallPanel } from '../../src/features/hall-overlay';

// The scene is faked: the tests drive what it would report, and read what it is given.
const scene = vi.hoisted(() => ({
  tablePick: null as ((anchorId: string) => void) | null,
  reducedMotion: undefined as boolean | undefined,
  nearest: null as ((anchorId: string | null) => void) | null,
}));

vi.mock('../../src/features/hall', async () => {
  const actual = await vi.importActual<typeof import('../../src/features/hall')>('../../src/features/hall');
  const ReactActual = await vi.importActual<typeof import('react')>('react');
  const FakeScene = (props: import('../../src/features/hall').HallSceneProps) => {
    scene.reducedMotion = props.reducedMotion;
    // Like the real scene, the controller is handed over once.
    ReactActual.useEffect(() => {
      const noop = () => {};
      props.onController?.({
        turn: noop, recenter: noop, setJoystick: noop, clearInput: noop, pause: noop, resume: noop,
        setTables: noop, setAvatar: noop, setSeated: noop, goToTable: noop, onFrame: noop,
        onNearestChange: (cb) => {
          scene.nearest = cb;
        },
        onTablePick: (cb) => {
          scene.tablePick = cb;
        },
      });
    }, []);
    return (
      <div
        role="application"
        aria-label="3D reading hall"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'e' && props.onStageKeyAction?.('preview')}
      />
    );
  };
  return { ...actual, HallScene: FakeScene };
});

const LOOK: AvatarAppearance = {
  skin: 1, face: 'A', body: 'Regular', hair: 'Tousled', hairColor: 'hair_black', top: 'Sweater',
  topColor: 'rust', bottom: 'Trousers', bottomColor: 'charcoal', acc: [], shoes: 'shoe_green',
  packColor: 'pack', hatColor: 'beanie',
};

const table = (n: number, over: Partial<HallTable> = {}): HallTable => ({
  roomId: `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`,
  title: `Table ${n}`, topic: 'Algorithms', description: null, hostName: 'Lan', state: 'open',
  online: 0, capacity: 6, anchorId: `T${n}` as HallTable['anchorId'], seats: [], matches: true, ...over,
});

function makeProps(over: Partial<HallStageProps> = {}): HallStageProps {
  return {
    tables: [table(1), table(2)],
    friends: { status: 'ready', list: [] },
    prefs: { status: 'ready', visibility: 'public', look: LOOK },
    preview: { status: 'idle', roomId: null, data: null },
    entry: { status: 'idle' },
    roomsStatus: 'ready', online: true, paused: false, reducedMotion: false, selfName: 'An',
    tableSearch: '', onTableSearch: vi.fn(), onClearFilters: vi.fn(),
    openRoomId: null, onOpenRoom: vi.fn(), onOpenRoomPage: vi.fn(),
    startRoomId: null, entryNote: null, panel: null, onPanel: vi.fn(),
    slots: { quickStudy: null, studyPlan: null, filters: null, trending: null, pager: null, notifications: null, rejoin: null },
    nav: [{ id: 'explore', label: 'Explore' }],
    onNavigate: vi.fn(), onListView: vi.fn(), onSit: vi.fn(), onWatch: vi.fn(), onOpenProfile: vi.fn(),
    onFriendsWanted: vi.fn(), onVisibility: vi.fn().mockResolvedValue(undefined), onEditLook: vi.fn(),
    onRetry: vi.fn(), onReady: vi.fn(), onUnsupported: vi.fn(),
    ...over,
  };
}

/** The stage with the parent state a real host keeps. */
function Host(over: Partial<HallStageProps>) {
  const [panel, setPanel] = React.useState<HallPanel | null>(over.panel ?? null);
  const [openRoomId, setOpenRoomId] = React.useState<string | null>(null);
  return <HallStage {...makeProps(over)} panel={panel} onPanel={setPanel} openRoomId={openRoomId} onOpenRoom={setOpenRoomId} />;
}

function setMedia({ desktop = true, reduce = false } = {}) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('min-width') ? desktop : query.includes('reduced-motion') ? reduce : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

beforeAll(() => {
  // Radix Select needs these; jsdom lacks them.
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

beforeEach(() => {
  scene.tablePick = null;
  window.innerHeight = 768;
  setMedia();
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function chooseVisibility(user: ReturnType<typeof userEvent.setup>, label: 'Public' | 'Private') {
  screen.getByRole('combobox', { name: 'My table visibility' }).focus();
  await user.keyboard('{Enter}');
  await user.click(await screen.findByRole('option', { name: label }));
}

describe('088D1A review: visibility', () => {
  it('retries exactly the value that failed', async () => {
    const user = userEvent.setup();
    const onVisibility = vi.fn().mockRejectedValueOnce(new Error('Could not save.')).mockResolvedValue(undefined);
    render(<HallStage {...makeProps({ panel: 'friends', onVisibility })} />);

    await chooseVisibility(user, 'Private');
    await user.click(await screen.findByRole('button', { name: 'Retry' }));

    expect(onVisibility.mock.calls).toEqual([['private'], ['private']]);
  });

  it.each(['Public', 'Private'] as const)('shows an unset visibility as unset and saves only a chosen %s', async (choice) => {
    const user = userEvent.setup();
    const onVisibility = vi.fn().mockResolvedValue(undefined);
    render(<HallStage {...makeProps({ panel: 'friends', onVisibility, prefs: { status: 'ready', visibility: null, look: LOOK } })} />);

    expect(screen.getByRole('combobox', { name: 'My table visibility' })).toHaveTextContent('Not set');
    expect(onVisibility).not.toHaveBeenCalled();
    await chooseVisibility(user, choice);
    expect(onVisibility.mock.calls).toEqual([[choice.toLowerCase()]]);
  });
});

describe('088D1A review: table tap and focus', () => {
  it('calls the current onOpenRoom and onPanel on a tap', () => {
    const stale = { onOpenRoom: vi.fn(), onPanel: vi.fn() };
    const current = { onOpenRoom: vi.fn(), onPanel: vi.fn() };
    const { rerender } = render(<HallStage {...makeProps(stale)} />);
    rerender(<HallStage {...makeProps(current)} />);

    act(() => scene.tablePick!('L2'));

    expect(current.onOpenRoom).toHaveBeenCalledWith(table(2).roomId);
    expect(current.onPanel).toHaveBeenCalledWith('preview');
    expect(stale.onOpenRoom).not.toHaveBeenCalled();
    expect(stale.onPanel).not.toHaveBeenCalled();
  });

  it.each(['tap', 'E'])('returns focus to the stage after closing a Preview opened by %s', async (how) => {
    const user = userEvent.setup();
    render(<Host />);
    const stage = screen.getByRole('application', { name: '3D reading hall' });

    // An earlier panel with its own trigger must not get the focus back.
    await user.click(screen.getByRole('button', { name: 'Friends' }));
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    stage.focus();
    if (how === 'tap') act(() => scene.tablePick!('L1'));
    else {
      act(() => scene.nearest!('L1'));
      fireEvent.keyDown(stage, { key: 'e' });
    }
    await user.click(await screen.findByRole('button', { name: 'Close' }));

    await waitFor(() => expect(stage).toHaveFocus());
  });
});

describe('088D1A review: search results', () => {
  const openSearch = async () => {
    await userEvent.setup().click(screen.getByRole('searchbox'));
  };

  it('lists what matches without filtering a second time', async () => {
    render(<HallStage {...makeProps({ tableSearch: 'graph theory', tables: [table(1), table(2, { matches: false })] })} />);
    await openSearch();

    expect(screen.getByRole('button', { name: /Table 1/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Table 2/ })).not.toBeInTheDocument();
  });

  it('says so when nothing matches', async () => {
    render(<HallStage {...makeProps({ tables: [table(1, { matches: false })] })} />);
    await openSearch();

    expect(screen.getByText('No rooms match these filters.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Table 1/ })).not.toBeInTheDocument();
  });
});

describe('088D1A review: empty hall below 1024 px', () => {
  it('shows the quiet card and Create a room', async () => {
    setMedia({ desktop: false });
    const onNavigate = vi.fn();
    render(<HallStage {...makeProps({ tables: [], onNavigate })} />);

    expect(screen.getByText('The hall is quiet right now.')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Create a room' }));
    expect(onNavigate).toHaveBeenCalledWith('rooms');
  });

  it('keeps them in the Nexus menu on a short screen', async () => {
    setMedia({ desktop: false });
    window.innerHeight = 568;
    render(<Host tables={[]} />);
    expect(screen.queryByText('The hall is quiet right now.')).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Nexus' }));

    const menu = await screen.findByRole('dialog');
    expect(within(menu).getByText('The hall is quiet right now.')).toBeInTheDocument();
    expect(within(menu).getByRole('button', { name: 'Create a room' })).toBeInTheDocument();
  });
});

describe('088D1A review: retry', () => {
  it('retries the Preview through onRetry', async () => {
    const onRetry = vi.fn();
    render(
      <HallStage
        {...makeProps({
          onRetry,
          panel: 'preview',
          openRoomId: table(1).roomId,
          preview: { status: 'unavailable', roomId: table(1).roomId, data: null },
        })}
      />,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('retries Friends through onRetry', async () => {
    const onRetry = vi.fn();
    render(<HallStage {...makeProps({ onRetry, panel: 'friends', friends: { status: 'error', list: [] } })} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('088D1A review: Reduce motion', () => {
  it.each([false, true])('starts from the system setting (%s) and the switch changes the hall', async (system) => {
    setMedia({ desktop: false, reduce: system });
    render(<HallStage {...makeProps({ panel: 'view' })} />);
    const toggle = screen.getByRole('switch', { name: 'Reduce motion' });
    expect(toggle).toHaveAttribute('aria-checked', String(system));
    expect(scene.reducedMotion).toBe(system);

    await userEvent.setup().click(toggle);

    expect(toggle).toHaveAttribute('aria-checked', String(!system));
    expect(scene.reducedMotion).toBe(!system);
  });
});

// The real runtime over fake WebGL, assets and avatars.
async function startRuntime() {
  vi.resetModules();
  const actualThree = await vi.importActual<typeof import('three')>('three');
  const made: ReturnType<typeof fakeAvatar>[] = [];
  function fakeAvatar() {
    return {
      root: new actualThree.Group(),
      mesh: { castShadow: true, frustumCulled: false, boundingSphere: null as unknown, computeBoundingSphere: vi.fn(), skeleton: { dispose: vi.fn() } },
      mixer: { update: vi.fn() },
      play: vi.fn(), stride: vi.fn(), light: vi.fn(), lod: vi.fn(), dispose: vi.fn(),
    };
  }
  let loop: (() => void) | null = null;
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  (globalThis as { WebGLRenderingContext?: unknown }).WebGLRenderingContext = function FakeGL() {};

  vi.doMock('three', () => ({
    ...actualThree,
    WebGLRenderer: class {
      shadowMap = { enabled: false, type: 0 };
      info = { autoReset: true, render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 }, reset() {} };
      setPixelRatio() {}
      setSize() {}
      setAnimationLoop(cb: (() => void) | null) { loop = cb; }
      async compileAsync() {}
      render() {}
      dispose() {}
      getContext() { return { isContextLost: () => false, getExtension: () => null }; }
    },
  }));
  const seat = (x: number, y: number) => [x, y, 0];
  vi.doMock('../../src/features/hall/worldLoader', () => ({
    ensureCustomToneMapping: () => {},
    loadHallWorld: async () => ({
      places: { ...probes,
        lamps: [], sign: [], plants: [], props: {}, grid: [1, 1, 1, 0, 0, 1], v: [1, 1, 1],
        // L1 is at the spawn, L8 far down the hall.
        tables: { L1: [0, -6], L8: [0, 30] },
        solids: [[0, -6, 1.24, 0.6], [0, 30, 1.24, 0.6]],
        seats: { L1: [seat(0, -6), seat(1, -6)], L8: [seat(0, 30)] },
      },
      probeAt: () => ({}), cull: () => {}, hidePlants: () => {}, dispose: () => {},
    }),
  }));
  vi.doMock('../../src/features/hall/avatarLoader', () => ({
    loadAvatarFactory: async () => ({
      createAvatar: () => {
        const avatar = fakeAvatar();
        made.push(avatar);
        return avatar;
      },
      dispose: () => {},
    }),
  }));
  vi.doMock('../../src/features/hall/effects', () => {
    const mesh = () => Object.assign(new actualThree.InstancedMesh(new actualThree.BufferGeometry(), new actualThree.MeshBasicMaterial(), 28));
    return {
      createContactShadow: mesh, createLampHalos: mesh, createSunShafts: mesh, createTargetRing: mesh,
      createHallLabels: async () => mesh(),
    };
  });
  vi.doMock('../../src/features/hall/navigation', () => ({ createHallNavigation: () => ({ free: () => true, isCameraClear: () => true }) }));

  const { createHallRuntime } = await import('../../src/features/hall/sceneRuntime');
  const runtime = await createHallRuntime({ canvas: document.createElement('canvas'), stage: document.createElement('div'), onPhaseChange: () => {} });
  runtime.start();
  const self = made[0];
  const tick = (ms: number) => {
    now += ms;
    loop!();
  };
  return { runtime, made, self, seated: () => made.slice(1), tick };
}

describe('088D1A review: seated people', () => {
  afterEach(() => {
    for (const m of ['three', 'worldLoader', 'avatarLoader', 'effects', 'navigation']) {
      vi.doUnmock(m === 'three' ? m : `../../src/features/hall/${m}`);
    }
  });

  const a = { anchorId: 'L1', chair: 0 };
  const b = { anchorId: 'L1', chair: 1 };
  const far = { anchorId: 'L8', chair: 0 };

  it('keeps unchanged seats, builds only new ones and disposes the ones that left, skeleton included', async () => {
    const { runtime, seated } = await startRuntime();
    runtime.setSeated!([a, b]);
    for (let i = 0; i < 20; i += 1) runtime.setSeated!([{ ...a }, { ...b }]);
    expect(seated()).toHaveLength(2);
    expect(seated().map((s) => s.dispose.mock.calls.length)).toEqual([0, 0]);

    runtime.setSeated!([a, far]);
    expect(seated()).toHaveLength(3);
    const [first, second] = seated();
    expect(first.dispose).not.toHaveBeenCalled();
    expect(second.dispose).toHaveBeenCalledTimes(1);
    expect(second.mesh.skeleton.dispose).toHaveBeenCalledTimes(1);

    runtime.dispose();
    for (const s of seated()) expect(s.mesh.skeleton.dispose).toHaveBeenCalledTimes(1);
  });

  it('draws near people in detail and far people with the low version', async () => {
    const { runtime, seated, tick } = await startRuntime();
    runtime.setSeated!([a, far]);
    tick(16);
    const [near, distant] = seated();
    expect(near.lod).toHaveBeenLastCalledWith(true);
    expect(distant.lod).toHaveBeenLastCalledWith(false);
    runtime.dispose();
  });

  it('gives skipped idle frames their time back and clamps after a pause', async () => {
    const { runtime, self, tick } = await startRuntime();
    for (let i = 0; i < 300; i += 1) tick(16);
    self.mixer.update.mockClear();
    for (let i = 0; i < 100; i += 1) tick(16);
    const advanced = self.mixer.update.mock.calls.reduce((sum, [dt]) => sum + (dt as number), 0);
    expect(advanced).toBeCloseTo(1.6, 1);

    runtime.pause();
    runtime.resume();
    self.mixer.update.mockClear();
    tick(5000);
    tick(16);
    expect(Math.max(...self.mixer.update.mock.calls.map(([dt]) => dt as number))).toBeLessThanOrEqual(0.1);
    runtime.dispose();
  });

  it('holds idle animation still with reduced motion', async () => {
    const { runtime, self, seated, tick } = await startRuntime();
    runtime.setSeated!([a]);
    runtime.setReducedMotion(true);
    tick(16);
    self.mixer.update.mockClear();
    seated()[0].mixer.update.mockClear();
    for (let i = 0; i < 10; i += 1) tick(16);
    for (const [dt] of [...self.mixer.update.mock.calls, ...seated()[0].mixer.update.mock.calls]) expect(dt).toBe(0);
    runtime.dispose();
  });
});
