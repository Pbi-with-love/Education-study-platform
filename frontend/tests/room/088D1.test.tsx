import { readFileSync } from 'node:fs';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import * as THREE from 'three';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

// The real scene needs WebGL; this stands in for it at the runtime boundary.
const scene = vi.hoisted(() => ({
  fail: null as null | 'UNSUPPORTED' | 'error',
  created: 0,
  running: false,
  tables: {} as Record<string, string | null>,
  tap: null as null | ((anchorId: string) => void),
}));
vi.mock('../../src/features/hall/sceneRuntime', () => ({
  createHallRuntime: async (options: { onPhaseChange: (phase: string) => void }) => {
    if (scene.fail) {
      options.onPhaseChange(scene.fail === 'error' ? 'error' : 'unsupported');
      throw Object.assign(new Error('no scene'), { code: scene.fail === 'error' ? 'X' : 'UNSUPPORTED' });
    }
    scene.created += 1;
    const nothing = () => {};
    return {
      start: () => { scene.running = true; },
      pause: () => { scene.running = false; },
      resume: () => { scene.running = true; },
      dispose: () => { scene.running = false; },
      setKey: nothing,
      clearInput: nothing,
      setJoystick: nothing,
      turn: nothing,
      recenter: nothing,
      walkToClientPoint: () => false,
      setTables: (tables: Record<string, string | null>) => { scene.tables = tables; },
      setAvatar: nothing,
      setSeated: nothing,
      goToTable: nothing,
      onFrame: nothing,
      onTablePick: (cb: (anchorId: string) => void) => { scene.tap = cb; },
      onNearestChange: nothing,
      setReducedMotion: nothing,
      getSnapshot: () => ({ phase: 'ready' }),
      simulateContextLoss: nothing,
      projectFloorPoint: () => ({ x: 0, y: 0, visible: false }),
    };
  },
}));

import { loadAvatarFactory } from '../../src/features/hall/avatarLoader';
import { pickDrawnSeats } from '../../src/features/hall/drawnSeats';
import type { LoadedHallWorld } from '../../src/features/hall/worldLoader';
import { DEFAULT_APPEARANCE, resolveDressPlan } from '../../src/features/hall-avatar';
import { HallOverlay, type HallOverlayProps } from '../../src/features/hall-overlay';
import App from '../../src/App';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import { emitNotificationNew, makeNotification } from '../helpers/notifications';
import { fixtureLobby, fixturePreview, fixturePublicRoom, fixtureUser } from '../helpers/fixtures';

const ROOM_ID = '11111111-1111-4111-8111-111111111111';
const hallRoom = { ...fixturePublicRoom, id: ROOM_ID };
const stamp = () => {
  // The contract caps validity at 30 seconds from the same server timestamp.
  const now = Date.now();
  return {
    epoch: 'e1',
    revision: 1,
    serverTime: new Date(now).toISOString(),
    validUntil: new Date(now + 30_000).toISOString(),
  };
};

const emit = fakeSocket.emit.getMockImplementation()!;
fakeSocket.emit.mockImplementation((event: string, ...args: unknown[]) => {
  if (event === 'hall:sync') {
    const ack = args[args.length - 1] as (result: unknown) => void;
    queueMicrotask(() =>
      ack({ ok: true, data: { epoch: 'e1', revisions: { tables: 1, friends: 1, preferences: 1 } } }),
    );
  }
  return emit(event, ...args);
});

const hallRegion = () => screen.queryByLabelText('Reading hall');
const urlQuery = () => Object.fromEntries(new URLSearchParams(window.location.search));
const stored = () => window.localStorage.getItem(`nexus.preference.hallView.${fixtureUser.id}`);

function setReducedMotion() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query.includes('reduce') || query.includes('min-width'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

describe('spec 088D1: Explore in 2D and 3D', () => {
  let stub: ReturnType<typeof installAppStub>;
  let user: UserEvent;
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    Object.assign(scene, { fail: null, created: 0, running: false, tables: {}, tap: null });
    window.scrollTo = vi.fn();
    stub = installAppStub();
    user = userEvent.setup();
    const lobby = { status: 200, body: { ...fixtureLobby, publicRooms: [hallRoom] } };
    stub.setRoute('GET', '/api/rooms', lobby);
    stub.setRoute('GET', '/api/rooms?*', lobby);
    stub.setRoute('GET', '/api/rooms/hall-rooms', { status: 200, body: { ok: true, rooms: [hallRoom] } });
    stub.setRoute('GET', '/api/rooms/hall-seating?*', () => ({
      status: 200,
      body: { ok: true, stamp: stamp(), mapVersion: 1, tables: [{ roomId: ROOM_ID, anchorId: 'T1', seats: [] }] },
    }));
    stub.setRoute('GET', '/api/users/hall-preferences', () => ({
      status: 200,
      body: {
        ok: true,
        stamp: stamp(),
        visibility: { value: null, revision: 0 },
        look: { catalogVersion: 1, revision: 0, appearance: DEFAULT_APPEARANCE },
      },
    }));
    stub.setRoute('GET', '/api/social/friends', () => ({ status: 200, body: { ok: true, stamp: stamp(), friends: [] } }));
    stub.setRoute('GET', '/api/users/study-plan', { status: 200, body: { ok: true, plan: { version: 0, items: [], currentId: null } } });
    stub.setRoute('GET', `/api/rooms/${ROOM_ID}/preview`, () => ({ status: 200, body: fixturePreview({ roomId: ROOM_ID }) }));
  });

  afterEach(() => {
    toast.dismiss();
    setAccessToken(null);
    stub.restore();
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: originalMatchMedia });
  });

  const calls = (method: string, path: RegExp) =>
    stub.calls.filter((c) => c.method === method && path.test(c.path));

  async function open(search = '') {
    const view = renderAt(`/explore${search}`);
    await screen.findByRole('heading', { name: 'Study rooms' });
    return view;
  }

  async function openHall(search = '') {
    await open(search);
    await user.click(screen.getByRole('button', { name: '3D hall' }));
    await screen.findByLabelText('Reading hall');
    await waitFor(() => expect(scene.tables.T1).toBe(hallRoom.title));
  }

  async function previewByTap() {
    await act(async () => scene.tap!('T1'));
    return await screen.findByRole('button', { name: 'Sit down' });
  }

  it('opens 2D first and switches with one button, keeping every filter and storing the choice', async () => {
    await open('?q=graph&level=advanced&state=break');
    expect(hallRegion()).not.toBeInTheDocument();
    expect(calls('GET', /hall-/)).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: '3D hall' }));
    expect(await screen.findByLabelText('Reading hall')).toBeInTheDocument();
    expect(urlQuery()).toEqual({ q: 'graph', level: 'advanced', state: 'break', view: 'hall' });
    expect(stored()).toBe('true');
    expect(screen.queryByRole('navigation', { name: 'Primary navigation' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Study rooms' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Notifications/ })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Quick study/ })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /List view/ })).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'List view' }));
    expect(await screen.findByRole('heading', { name: 'Study rooms' })).toBeInTheDocument();
    expect(hallRegion()).not.toBeInTheDocument();
    expect(urlQuery()).toEqual({ q: 'graph', level: 'advanced', state: 'break' });
    expect(stored()).toBe('false');
    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();
  });

  it('keeps a filter change made in the hall, without closing it', async () => {
    await openHall();
    await user.type(screen.getByRole('searchbox', { name: 'Find a table or friend' }), 'graph');
    await waitFor(() => expect(urlQuery()).toEqual({ q: 'graph', view: 'hall' }));
    await user.click(screen.getByRole('tab', { name: 'Friends' }));
    await user.type(screen.getByRole('searchbox', { name: 'Find a table or friend' }), 'maya');
    expect(urlQuery()).toEqual({ q: 'graph', view: 'hall' });
    expect(window.localStorage.length).toBe(1);
    expect(hallRegion()).toBeInTheDocument();
  });

  it('applies the remembered hall once on a bare /explore, replacing history', async () => {
    window.localStorage.setItem(`nexus.preference.hallView.${fixtureUser.id}`, 'true');
    window.history.pushState(null, '', '/explore');
    const length = window.history.length;
    render(<App />);
    expect(await screen.findByLabelText('Reading hall')).toBeInTheDocument();
    expect(urlQuery()).toEqual({ view: 'hall' });
    expect(window.history.length).toBe(length);
  });

  it('does not apply the remembered hall to a filtered address or with reduced motion', async () => {
    window.localStorage.setItem(`nexus.preference.hallView.${fixtureUser.id}`, 'true');
    const first = await open('?level=advanced');
    expect(screen.getByRole('button', { name: '3D hall' })).toBeInTheDocument();
    expect(hallRegion()).not.toBeInTheDocument();
    first.unmount();
    setReducedMotion();
    await open();
    expect(hallRegion()).not.toBeInTheDocument();
    expect(urlQuery()).toEqual({});
  });

  it('opens a direct ?view=hall link with reduced motion too', async () => {
    setReducedMotion();
    renderAt('/explore?view=hall');
    expect(await screen.findByLabelText('Reading hall')).toBeInTheDocument();
  });

  it('leaves the hall with Back and stays in 2D although the hall is remembered', async () => {
    await openHall();
    await act(async () => window.history.back());
    expect(await screen.findByRole('heading', { name: 'Study rooms' })).toBeInTheDocument();
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(hallRegion()).not.toBeInTheDocument();
    expect(stored()).toBe('true');
  });

  it('keeps one Quick study timer across both views and says it ends at entry', async () => {
    await open();
    await user.click(screen.getByRole('button', { name: 'Quick study' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await user.click(screen.getByRole('button', { name: 'Collapse' }));

    await user.click(screen.getByRole('button', { name: '3D hall' }));
    await screen.findByLabelText('Reading hall');
    await waitFor(() => expect(scene.tables.T1).toBe(hallRoom.title));
    expect(screen.getByRole('button', { name: /^Quick study · \d\d:\d\d$/ })).toBeInTheDocument();
    await previewByTap();
    expect(screen.getByText('Your Quick study timer ends when you enter a table.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    await user.click(screen.getByRole('button', { name: 'List view' }));
    expect(await screen.findByRole('button', { name: /^Quick study · \d\d:\d\d$/ })).toBeInTheDocument();
  });

  it('enters once from a tapped table and remembers it came from the hall', async () => {
    stub.setRoute('POST', `/api/rooms/${ROOM_ID}/join`, {
      status: 200,
      body: { ok: true, room: hallRoom, sessionId: 'session-1', unlockedAchievement: null, messages: [] },
    });
    await openHall();
    const sit = await previewByTap();
    expect(screen.queryByRole('button', { name: 'Open room page' })).not.toBeInTheDocument();
    await user.dblClick(sit);
    await waitFor(() => expect(window.location.pathname).toBe(`/rooms/${hallRoom.slug}`));
    expect(calls('POST', /\/join$/).map((c) => c.jsonBody)).toEqual([{ silent: false }]);
    expect(window.history.state.usr).toEqual({ view: 'hall' });
  });

  it('watches silently through the same entry', async () => {
    stub.setRoute('POST', `/api/rooms/${ROOM_ID}/join`, {
      status: 200,
      body: { ok: true, room: hallRoom, sessionId: 'session-1', unlockedAchievement: null, messages: [] },
    });
    await openHall();
    await previewByTap();
    await user.click(screen.getByRole('button', { name: 'Watch silently' }));
    await waitFor(() => expect(calls('POST', /\/join$/).map((c) => c.jsonBody)).toEqual([{ silent: true }]));
  });

  it('keeps a refusal in Preview and offers the room page unless the table is full', async () => {
    stub.setRoute('POST', `/api/rooms/${ROOM_ID}/join`, {
      status: 403,
      body: { ok: false, code: 'FORBIDDEN', message: 'You cannot enter this room.' },
    });
    await openHall();
    await user.click(await previewByTap());
    expect(await screen.findByRole('button', { name: 'Open room page' })).toBeInTheDocument();
    expect(screen.getByText('You cannot enter this room.')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/explore');
    await user.click(screen.getByRole('button', { name: 'Open room page' }));
    expect(window.location.pathname).toBe(`/rooms/${hallRoom.slug}`);
  });

  it('offers no room page for a full table', async () => {
    stub.setRoute('GET', `/api/rooms/${ROOM_ID}/preview`, () => ({
      status: 200,
      body: fixturePreview({ roomId: ROOM_ID, join: { allowed: false, code: 'ROOM_FULL' } }),
    }));
    await openHall();
    await previewByTap();
    expect(screen.getByRole('button', { name: 'Sit down' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Open room page' })).not.toBeInTheDocument();
  });

  it('rejoins from the hall', async () => {
    stub.setRoute('POST', '/api/rooms/room-2/join', {
      status: 200,
      body: { ok: true, room: { ...hallRoom, id: 'room-2', slug: 'react-clinic' }, sessionId: 's-2', unlockedAchievement: null, messages: [] },
    });
    await openHall();
    await user.click(screen.getByRole('button', { name: 'Rejoin' }));
    await waitFor(() => expect(window.location.pathname).toMatch(/^\/rooms\//));
    expect(window.history.state.usr).toEqual({ view: 'hall' });
  });

  it('asks for seating of the placed rooms and reads them again on a tables invalidation', async () => {
    await openHall();
    expect(calls('GET', /hall-rooms/)).toHaveLength(1);
    expect(calls('GET', /hall-seating/)[0].path).toContain(ROOM_ID);
    await act(async () => fakeSocket.trigger('hall:invalidate', { epoch: 'e1', scope: 'tables', revision: 1 + 1 }));
    await waitFor(() => expect(calls('GET', /hall-rooms/).length).toBe(2));
  });

  it('uses the first unfiltered page while hall-rooms answers 404', async () => {
    stub.setRoute('GET', '/api/rooms/hall-rooms', { status: 404, body: { ok: false, code: 'NOT_FOUND', message: 'No.' } });
    await openHall('?level=advanced');
    expect(calls('GET', /^\/api\/rooms\?sort=for_you$/)).not.toHaveLength(0);
    expect(calls('GET', /hall-seating/)[0].path).toContain(ROOM_ID);
  });

  it('falls back to 2D without WebGL, says so, and keeps the preference and filters', async () => {
    scene.fail = 'UNSUPPORTED';
    await open('?level=advanced');
    await user.click(screen.getByRole('button', { name: '3D hall' }));
    expect(await screen.findByText('3D isn’t available on this device.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Study rooms' })).toBeInTheDocument();
    expect(urlQuery()).toEqual({ level: 'advanced' });
    expect(stored()).toBe('true');
  });

  it('keeps search and Friends working when the scene fails to load', async () => {
    scene.fail = 'error';
    await open();
    await user.click(screen.getByRole('button', { name: '3D hall' }));
    expect(await screen.findByText('Couldn’t load the reading hall.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Friends' }));
    await waitFor(() => expect(calls('GET', /social\/friends/)).toHaveLength(1));
  });

  it('pauses the hall behind Edit avatar and returns on Cancel', async () => {
    await openHall();
    await user.click(screen.getByRole('button', { name: 'Your avatar' }));
    await user.click(await screen.findByRole('button', { name: 'Edit avatar' }));
    expect(await screen.findByRole('heading', { name: 'Edit avatar' })).toBeInTheDocument();
    expect(scene.running).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Edit avatar' })).not.toBeInTheDocument());
    await waitFor(() => expect(scene.running).toBe(true));
  });

  it('shows a live notification toast in the hall', async () => {
    await openHall();
    await emitNotificationNew(
      fakeSocket,
      makeNotification({ type: 'group_invited', room: null, group: { id: 'g-1', name: 'Night owls', icon: 'code', color: 'blue' } }),
      1,
    );
    expect(await screen.findByText(/Night owls/)).toBeInTheDocument();
  });

  it('shows the Sidebar destinations in Nexus and follows them', async () => {
    await openHall();
    await user.click(screen.getByRole('button', { name: 'Nexus' }));
    const nav = await screen.findByRole('navigation', { name: 'Nexus sections' });
    for (const name of ['Explore', 'Dashboard', 'Profile', 'Study Room', 'Groups', 'Notes', 'Community', 'Settings', 'Log out']) {
      expect(within(nav).getByRole('button', { name })).toBeInTheDocument();
    }
    expect(within(nav).queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument();
    await user.click(within(nav).getByRole('button', { name: 'Dashboard' }));
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
  });

  it('keeps the overlay study plan panel closed for clicks inside the plan sheet', async () => {
    const onActivePanelChange = vi.fn();
    const noop = () => {};
    const { createPortal } = await import('react-dom');
    const props = {
      view: 'hall', layout: 'desktop', sceneSlot: null, selectedRoomId: null, tables: [], friends: [],
      preview: { status: 'idle' }, actionState: { status: 'idle' }, myTableVisibility: null, selfLabel: 'An',
      onActivePanelChange,
      studyPlanSlot: (
        <>
          <button type="button">Plan</button>
          {createPortal(<p>Inside the sheet</p>, document.body)}
        </>
      ),
      onSelect: noop, onPreview: noop, onSit: noop, onWatch: noop, onEditAvatar: noop, onViewChange: noop,
      onPanelChange: noop, onQuickStudy: noop, onRecenter: noop, onTurnCamera: noop, onNavigate: noop,
      onOpenFriendProfile: noop, onFindStudyBuddies: noop, onOtherTables: noop, onRetryTables: noop,
      onRetryFriends: noop, onRetryPreview: noop, onLeaveCurrentTable: noop, onMyTableVisibilityChange: noop,
      onReducedMotionChange: noop,
    } as unknown as HallOverlayProps;
    render(<HallOverlay {...props} />);
    await user.click(screen.getByText('Inside the sheet'));
    expect(onActivePanelChange).not.toHaveBeenCalled();
  });
});

describe('spec 088D1: the drawn people follow the learner', () => {
  const seats = Array.from({ length: 30 }, (_, i) => ({ key: `s${i}`, x: i, y: 0 }));

  it('draws the nearest and changes them as the learner walks', () => {
    const near = pickDrawnSeats(seats, [0, 0], 24, new Set());
    expect([...near].sort()).toEqual(seats.slice(0, 24).map((s) => s.key).sort());
    const far = pickDrawnSeats(seats, [29, 0], 24, near);
    expect([...far].sort()).toEqual(seats.slice(6).map((s) => s.key).sort());
  });

  it('keeps who is drawn when someone else is only barely nearer', () => {
    const two = [{ key: 'a', x: -5, y: 0 }, { key: 'b', x: 5, y: 0 }];
    expect([...pickDrawnSeats(two, [0.2, 0], 1, new Set(['a']))]).toEqual(['a']);
    expect([...pickDrawnSeats(two, [1, 0], 1, new Set(['a']))]).toEqual(['b']);
  });
});

describe('spec 088D1: avatar leftovers', () => {
  const palette = JSON.parse(readFileSync('public/hall/palette.json', 'utf8')) as Record<string, number>;
  const world = { palette: new THREE.MeshStandardMaterial(), probeAt: (_x: number, _z: number, _y: number, out: THREE.Vector3) => out } as unknown as LoadedHallWorld;
  const parts = resolveDressPlan(DEFAULT_APPEARANCE).parts;

  async function factory() {
    const loader = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = new THREE.Group();
    const rig = new THREE.Group();
    rig.name = 'Avatar_Rig';
    const bone = new THREE.Bone();
    bone.name = 'root';
    rig.add(bone);
    gltf.add(rig);
    for (const name of parts.flatMap((p) => [p, `${p}_Far`])) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(6).fill(0), 2));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(12).fill(0), 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
      g.setIndex([0, 1, 2]);
      const mesh = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial());
      mesh.name = name.startsWith('Avatar_') ? name : `Avatar_${name}`;
      mesh.bind(new THREE.Skeleton([bone]));
      rig.add(mesh);
    }
    vi.spyOn(loader.GLTFLoader.prototype, 'loadAsync').mockResolvedValue({ scene: gltf, animations: [] } as never);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => palette } as Response);
    return loadAvatarFactory(world, '/hall/');
  }

  afterEach(() => vi.restoreAllMocks());

  it('frees the bone texture when an avatar is disposed', async () => {
    const made = (await factory()).createAvatar(DEFAULT_APPEARANCE);
    const free = vi.spyOn(made.mesh.skeleton, 'dispose');
    made.dispose();
    expect(free).toHaveBeenCalledTimes(1);
  });

  it('draws an unknown hair or top as the default instead of failing', async () => {
    const { createAvatar } = await factory();
    const usual = createAvatar(DEFAULT_APPEARANCE).mesh.geometry.attributes.position.count;
    const odd = createAvatar({ ...DEFAULT_APPEARANCE, hair: 'Mohawk', top: 'Toga' });
    expect(odd.mesh.geometry.attributes.position.count).toBe(usual);
  });
});
