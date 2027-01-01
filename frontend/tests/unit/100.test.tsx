import probes from '../fixtures/096/probes.json';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AvatarAppearance } from '@nexus/contracts';
import { HallStage, type HallStageProps, type HallTable } from '../../src/features/hall-integration/view';
import type { SitDown } from '../../src/features/hall-integration/view/useSitDown';
import type { HallPanel } from '../../src/features/hall-overlay';

// Spec 100: the learner sits down before the room opens. The real HallScene, runtime and movement run here; only WebGL, the assets and the route planner are faked.
const world = vi.hoisted(() => ({
  camera: null as import('three').PerspectiveCamera | null,
  loop: null as (() => void) | null,
  avatars: [] as import('three').Group[],
  noRoute: false,
  goals: [] as [number, number][],
  ring: null as import('three').Object3D | null,
  chair: [] as [number, number][],
  plays: [] as string[],
}));

// The learner's chair at L1, as the server's seat s01.
const CHAIR = [0, 0.6, 0];
// L1 is far ahead of the spawn, L3 is right beside it.
const TABLES = { L1: [0, 0], L3: [0, -5] } as Record<string, [number, number]>;

vi.mock('three', async () => {
  const actual = await vi.importActual<typeof import('three')>('three');
  return {
    ...actual,
    WebGLRenderer: class {
      shadowMap = { enabled: false, type: 0 };
      info = { autoReset: true, render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 }, reset() {} };
      setPixelRatio() {}
      setSize() {}
      setAnimationLoop(cb: (() => void) | null) {
        world.loop = cb;
      }
      async compileAsync() {}
      render(_scene: unknown, camera: import('three').PerspectiveCamera) {
        world.camera = camera;
      }
      dispose() {}
      getContext() {
        return { isContextLost: () => false, getExtension: () => null };
      }
    },
  };
});
vi.mock('../../src/features/hall/worldLoader', () => ({
  ensureCustomToneMapping: () => {},
  loadHallWorld: async () => ({
    places: { ...probes, lamps: [], sign: [], plants: [], props: {}, grid: [1, 1, 1, 0, 0, 1], v: [1, 1, 1], tables: TABLES, seats: { L1: [CHAIR] }, solids: [[0, 0, 1.24, 0.6], [0, 0, 1, 1], [0, -5, 1.24, 0.6], [0, -5, 1, 1]] },
    probeAt: () => ({}),
    cull: () => {},
    hidePlants: () => {},
    moveChair: (_pose: number[], pull: number, free = 0) => world.chair.push([pull, free]),
    dispose: () => {},
  }),
}));
vi.mock('../../src/features/hall/avatarLoader', async () => {
  const actualThree = await vi.importActual<typeof import('three')>('three');
  return {
    loadAvatarFactory: async () => ({
      createAvatar: () => {
        const root = new actualThree.Group();
        world.avatars.push(root);
        return {
          root,
          mesh: { castShadow: true, skeleton: { dispose() {} } },
          mixer: { update() {} },
          play(name: string) { world.plays.push(name); },
          stride() {},
          light() {},
          lod() {},
          dispose() {},
        };
      },
      dispose: () => {},
    }),
  };
});
vi.mock('../../src/features/hall/effects', async () => {
  const actualThree = await vi.importActual<typeof import('three')>('three');
  const mesh = () => new actualThree.InstancedMesh(new actualThree.BufferGeometry(), new actualThree.MeshBasicMaterial(), 28);
  return {
    createContactShadow: mesh,
    createLampHalos: mesh,
    createSunShafts: mesh,
    createTargetRing: () => (world.ring = Object.assign(mesh(), { visible: false })),
    createHallLabels: async () => mesh(),
  };
});
vi.mock('../../src/features/hall/navigation', () => ({
  createHallNavigation: () => ({
    free: () => true,
    isCameraClear: () => true,
    step: (pos: [number, number], dx: number, dy: number) => [pos[0] + dx, pos[1] + dy],
    path: (_from: [number, number], to: [number, number]) => {
      if (world.noRoute) return [];
      world.goals.push(to);
      return [to];
    },
  }),
}));

const LOOK: AvatarAppearance = {
  skin: 1, face: 'A', body: 'Regular', hair: 'Tousled', hairColor: 'hair_black', top: 'Sweater',
  topColor: 'rust', bottom: 'Trousers', bottomColor: 'charcoal', acc: [], shoes: 'shoe_green',
  packColor: 'pack', hatColor: 'beanie',
};

const table = (n: number, over: Partial<HallTable> = {}): HallTable => ({
  roomId: `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`,
  title: `Table ${n}`, topic: 'Algorithms', description: null, hostName: 'Lan', state: 'open',
  online: 0, capacity: 6, anchorId: `L${n}` as HallTable['anchorId'], seats: [], matches: true, ...over,
});

const spies = { onPanel: vi.fn(), onSit: vi.fn(), onOpenRoom: vi.fn() };

function Host(over: Partial<HallStageProps>) {
  const [panel, setPanel] = React.useState<HallPanel | null>(null);
  const [openRoomId, setOpenRoomId] = React.useState<string | null>(null);
  return (
    <HallStage
      tables={[table(1), table(3)]}
      friends={{ status: 'ready', list: [] }}
      prefs={{ status: 'ready', look: LOOK }}
      preview={{ status: 'idle', roomId: null, data: null }}
      entry={{ status: 'idle' }}
      roomsStatus="ready" online paused={false} reducedMotion={false} selfName="An"
      tableSearch="" onTableSearch={vi.fn()} onClearFilters={vi.fn()}
      startRoomId={null} entryNote={null}
      slots={{ quickStudy: null, studyPlan: null, filters: null, trending: null, pager: null, notifications: null, rejoin: null }}
      nav={[{ id: 'explore', label: 'Explore' }]}
      onNavigate={vi.fn()} onListView={vi.fn()} onWatch={vi.fn()} onOpenProfile={vi.fn()}
      onFriendsWanted={vi.fn()} onEditLook={vi.fn()}
      onRetry={vi.fn()} onReady={vi.fn()} onUnsupported={vi.fn()}
      {...over}
      onSit={spies.onSit}
      panel={panel}
      onPanel={(next) => {
        spies.onPanel(next);
        setPanel(next);
      }}
      openRoomId={openRoomId}
      onOpenRoom={(id) => {
        spies.onOpenRoom(id);
        setOpenRoomId(id);
      }}
    />
  );
}

let now = 1000;
let desktop = true;
let reduce = false;

beforeEach(() => {
  now = 1000;
  desktop = true;
  reduce = false;
  Object.assign(world, { camera: null, loop: null, avatars: [], noRoute: false, goals: [], ring: null, chair: [], plays: [] });
  Object.values(spies).forEach((s) => s.mockReset());
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.setPointerCapture = () => {};
  (globalThis as { WebGLRenderingContext?: unknown }).WebGLRenderingContext = function FakeGL() {};
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1024, 768));
  window.innerWidth = 1024;
  window.innerHeight = 768;
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('min-width') ? desktop : query.includes('reduced-motion') ? reduce : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

const stage = () => screen.getByRole('application', { name: /3D reading hall/ });
const canvas = () => stage().querySelector('canvas')!;
// The stage applies the look once ready, which replaces the avatar.
const self = () => world.avatars[world.avatars.length - 1].position;
const panels = () => spies.onPanel.mock.calls.filter(([p]) => p === 'preview').length;

async function mount(over: Partial<HallStageProps> = {}) {
  const view = render(<Host {...over} />);
  await waitFor(() => expect(stage()).toHaveAttribute('tabindex', '0'));
  await waitFor(() => expect(world.loop).not.toBeNull());
  return view;
}

function tick(frames = 1) {
  act(() => {
    for (let i = 0; i < frames; i += 1) {
      now += 50;
      world.loop?.();
    }
  });
}




const sitRef: React.MutableRefObject<SitDown | null> = { current: null };
const room = table(1).roomId;

async function ready(over: Partial<HallStageProps> = {}) {
  const view = await mount({ sitRef, ...over });
  await waitFor(() => expect(sitRef.current).not.toBeNull());
  return view;
}

// No argument: s01. An explicit `undefined`: the server gave no seat.
function sit(...seat: [(string | undefined)?]) {
  const seatId = seat.length ? seat[0] : 's01';
  const done = vi.fn();
  act(() => { void sitRef.current!(room, seatId).then(done); });
  return done;
}

const settle = () => act(async () => {});
const sitting = () => document.documentElement.hasAttribute('data-hall-sitting');

describe('100: sitting down at the chair the server gave', () => {
  it('turns, pulls the chair out, sits, pushes it in, then resolves', async () => {
    await ready();
    const done = sit();
    expect(sitting()).toBe(true);
    tick(4);
    await settle();
    expect(Math.max(...world.chair.map(([pull]) => pull))).toBeGreaterThan(0.1);
    tick(20);
    await settle();
    expect(world.plays).toContain('SitDown');
    expect(done).not.toHaveBeenCalled();
    tick(30);
    await settle();
    expect(done).toHaveBeenCalledTimes(1);
    expect(world.chair.at(-1)).toEqual([0, 0]);
    expect(self().x).toBeCloseTo(CHAIR[0], 2);
    expect(-self().z).toBeCloseTo(CHAIR[1], 2);
    expect(sitting()).toBe(false);
  });

  it('eases behind and beside the chair during the animation and restores the follow camera', async () => {
    await ready();
    tick(25);
    const before = world.camera!.position.z - self().z;
    sit();
    tick(20);
    const during = world.camera!.position.clone();
    expect(-during.z).toBeGreaterThan(CHAIR[1] + 1);
    expect(during.x).toBeGreaterThan(CHAIR[0] + 0.5);
    tick(60);
    expect(world.camera!.position.z - self().z).toBeCloseTo(before, 1);
  });

  it.each([['a seat with no chair', 's11'], ['no seat', undefined]])('goes straight in with %s', async (_n, seat) => {
    await ready();
    const done = sit(seat);
    await settle();
    expect(done).toHaveBeenCalled();
    expect(world.chair).toHaveLength(0);
    expect(sitting()).toBe(false);
  });

  it('offers nothing with reduced motion', async () => {
    reduce = true;
    await mount({ sitRef });
    tick(3);
    expect(sitRef.current).toBeNull();
  });

  it.each([
    ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
    ['a second click', () => fireEvent.pointerDown(document.body)],
    ['a hidden tab', () => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      fireEvent(document, new Event('visibilitychange'));
    }],
    ['context loss', () => fireEvent(canvas(), new Event('webglcontextlost', { cancelable: true }))],
  ])('skips to the room on %s', async (_name, skip) => {
    await ready();
    const done = sit();
    tick(3);
    act(() => { skip(); });
    await settle();
    expect(done).toHaveBeenCalledTimes(1);
    expect(sitting()).toBe(false);
  });

  it('resolves when the learner leaves the page', async () => {
    const view = await ready();
    const done = sit();
    tick(3);
    view.unmount();
    await settle();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('never takes longer than 3 s, even when no frame is drawn', async () => {
    await ready();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const done = sit();
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(done).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('runs the hall on a phone, where the open Preview had paused it', async () => {
    desktop = false;
    window.innerWidth = 375;
    await ready();
    fireEvent.keyDown(stage(), { code: 'KeyE', key: 'e' });
    await waitFor(() => expect(world.loop).toBeNull());
    sit();
    await waitFor(() => expect(world.loop).not.toBeNull());
  });

  it('ignores walking keys while sitting down', async () => {
    await ready();
    sit();
    fireEvent.keyDown(stage(), { code: 'KeyA', key: 'a' });
    tick(20);
    expect(self().x).toBeCloseTo(CHAIR[0], 1);
    expect(-self().z).toBeCloseTo(CHAIR[1], 1);
    expect(panels()).toBe(0);
  });
});
