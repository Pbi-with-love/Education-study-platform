import probes from '../fixtures/096/probes.json';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { AvatarAppearance } from '@nexus/contracts';
import { HallStage, type HallStageProps, type HallTable } from '../../src/features/hall-integration/view';
import type { HallPanel } from '../../src/features/hall-overlay';

// The real HallScene, runtime and movement run here; only WebGL, the assets and the route planner are faked.
const world = vi.hoisted(() => ({
  camera: null as import('three').PerspectiveCamera | null,
  loop: null as (() => void) | null,
  avatars: [] as import('three').Group[],
  noRoute: false,
  goals: [] as [number, number][],
  ring: null as import('three').Object3D | null,
}));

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
    places: { ...probes, lamps: [], sign: [], plants: [], props: {}, grid: [1, 1, 1, 0, 0, 1], v: [1, 1, 1], tables: TABLES, seats: {}, solids: [[0, 0, 1.24, 0.6], [0, 0, 1, 1], [0, -5, 1.24, 0.6], [0, -5, 1, 1]] },
    probeAt: () => ({}),
    cull: () => {},
    hidePlants: () => {},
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
          play() {},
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
      prefs={{ status: 'ready', visibility: 'public', look: LOOK }}
      preview={{ status: 'idle', roomId: null, data: null }}
      entry={{ status: 'idle' }}
      roomsStatus="ready" online paused={false} reducedMotion={false} selfName="An"
      tableSearch="" onTableSearch={vi.fn()} onClearFilters={vi.fn()}
      startRoomId={null} entryNote={null}
      slots={{ quickStudy: null, studyPlan: null, filters: null, trending: null, pager: null, notifications: null, rejoin: null }}
      nav={[{ id: 'explore', label: 'Explore' }]}
      onNavigate={vi.fn()} onListView={vi.fn()} onWatch={vi.fn()} onOpenProfile={vi.fn()}
      onFriendsWanted={vi.fn()} onVisibility={vi.fn().mockResolvedValue(undefined)} onEditLook={vi.fn()}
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
  Object.assign(world, { camera: null, loop: null, avatars: [], noRoute: false, goals: [], ring: null });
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

function tapAt(x: number, y: number, z: number) {
  world.camera!.updateMatrixWorld();
  const p = new THREE.Vector3(x, z, -y).project(world.camera!);
  const at = { pointerId: 1, button: 0, clientX: ((p.x + 1) / 2) * 1024, clientY: ((1 - p.y) / 2) * 768 };
  fireEvent.pointerDown(canvas(), at);
  fireEvent.pointerUp(canvas(), at);
}

const tapTable = (id: 'L1' | 'L3') => tapAt(TABLES[id][0], TABLES[id][1], 0.8);

/** Long enough for any walk in this hall. */
const finish = () => tick(300);

describe('088G: a tapped table is walked to, then previewed', () => {
  it('opens one Preview only on arrival, beside the table, without sitting', async () => {
    await mount();
    tapTable('L1');
    expect(world.goals).toHaveLength(1);
    expect(panels()).toBe(0);
    tick(5);
    expect(panels()).toBe(0);
    expect(world.ring!.visible).toBe(true);
    expect(document.querySelector('[data-hall-tag="true"]')).toHaveTextContent('Table 1');

    finish();

    expect(panels()).toBe(1);
    expect(spies.onOpenRoom).toHaveBeenLastCalledWith(table(1).roomId);
    expect(spies.onSit).not.toHaveBeenCalled();
    // The nearest point beside L1 from the spawn is on its near side.
    expect(self().x).toBeCloseTo(0, 1);
    expect(-self().z).toBeCloseTo(-1.35, 1);
    await waitFor(() => expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true));
  });

  it('opens at once when already beside the table', async () => {
    await mount();
    tapTable('L3');
    expect(panels()).toBe(1);
    expect(world.goals).toHaveLength(0);
  });

  it('opens at once when there is no route', async () => {
    await mount();
    world.noRoute = true;
    tapTable('L1');
    expect(panels()).toBe(1);
  });

  it('opens at once with reduced motion', async () => {
    reduce = true;
    await mount();
    tapTable('L1');
    expect(panels()).toBe(1);
    expect(world.goals).toHaveLength(0);
  });

  it.each([
    ['a movement key', () => fireEvent.keyDown(stage(), { code: 'KeyA', key: 'a' })],
    ['a floor click', () => tapAt(3, -4, 0)],
    ['Escape on the stage', () => fireEvent.keyDown(stage(), { key: 'Escape' })],
    ['Escape elsewhere', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
    ['context loss', () => fireEvent(canvas(), new Event('webglcontextlost', { cancelable: true }))],
  ])('is cancelled by %s', async (_name, cancel) => {
    await mount();
    tapTable('L1');
    tick(3);
    act(() => {
      cancel();
    });
    finish();
    expect(panels()).toBe(0);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is cancelled by the joystick', async () => {
    desktop = false;
    await mount();
    tapTable('L1');
    tick(3);
    const joystick = screen.getByRole('application', { name: /Movement joystick/ });
    fireEvent.pointerDown(joystick, { pointerId: 2, clientX: 30, clientY: 0 });
    tick(2);
    fireEvent.pointerUp(joystick, { pointerId: 2 });
    finish();
    expect(panels()).toBe(0);
  });

  it('is cancelled by opening another panel', async () => {
    await mount();
    tapTable('L1');
    tick(3);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Friends' }));
    finish();
    expect(panels()).toBe(0);
  });

  it('is replaced by a tap on another table', async () => {
    await mount();
    tapTable('L1');
    tick(3);
    tapTable('L3');
    finish();
    expect(panels()).toBe(1);
    expect(spies.onOpenRoom).toHaveBeenCalledTimes(1);
    expect(spies.onOpenRoom).toHaveBeenLastCalledWith(table(3).roomId);
  });

  it('is cancelled by leaving the hall', async () => {
    const view = await mount();
    tapTable('L1');
    tick(3);
    const loop = world.loop!;
    view.unmount();
    for (let i = 0; i < 300; i += 1) {
      now += 50;
      loop();
    }
    expect(panels()).toBe(0);
  });

  it('opens nothing when the room is gone on arrival', async () => {
    const view = await mount();
    tapTable('L1');
    tick(3);
    view.rerender(<Host tables={[table(3)]} />);
    finish();
    expect(panels()).toBe(0);
    expect(spies.onOpenRoom).not.toHaveBeenCalled();
  });

  it('does nothing for a table without a room', async () => {
    await mount({ tables: [table(3)] });
    tapTable('L1');
    finish();
    expect(world.goals).toHaveLength(0);
    expect(panels()).toBe(0);
  });

  it('keeps E beside a table opening Preview, never sitting', async () => {
    await mount();
    tick(5);
    fireEvent.keyDown(stage(), { code: 'KeyE', key: 'e' });
    expect(panels()).toBe(1);
    expect(spies.onOpenRoom).toHaveBeenLastCalledWith(table(3).roomId);
    expect(spies.onSit).not.toHaveBeenCalled();
  });
});
