import { act, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const socket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => socket }));

// The real scene needs WebGL.
const scene = vi.hoisted(() => ({ title: null as string | null, tap: null as null | ((id: string) => void) }));
vi.mock('../../src/features/hall/sceneRuntime', () => ({
  createHallRuntime: async () => new Proxy({
    onTablePick: (cb: (id: string) => void) => { scene.tap = cb; },
    setTables: (tables: Record<string, string | null>) => { scene.title = tables.L1 ?? null; },
    getSnapshot: () => ({ phase: 'ready' }),
    walkToClientPoint: () => false,
    projectFloorPoint: () => ({ x: 0, y: 0, visible: false }),
  } as Record<string, unknown>, {
    get: (target, key: string) => (key === 'then' ? undefined : target[key] ?? (() => {})),
  }),
}));

import { DEFAULT_APPEARANCE } from '../../src/features/hall-avatar';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt, ROOM_PATH, sent } from '../helpers/app';
import { fixtureLobby, fixturePreview, fixturePublicRoom } from '../helpers/fixtures';
import { enterThroughPreview } from '../helpers/entry';

const ROOM_ID = '11111111-1111-4111-8111-111111111111';
const hallRoom = { ...fixturePublicRoom, id: ROOM_ID };
const stamp = () => {
  // Both timestamps must use the same instant to stay within the 30-second contract limit.
  const now = Date.now();
  return {
    epoch: 'e1', revision: 1,
    serverTime: new Date(now).toISOString(),
    validUntil: new Date(now + 30_000).toISOString(),
  };
};
const prefs = (value: 'public' | 'private' | null = null) => ({
  status: 200,
  body: {
    ok: true, stamp: stamp(), visibility: { value, revision: 0 },
    look: { catalogVersion: 1, revision: 0, appearance: DEFAULT_APPEARANCE },
  },
});
const fail = (status: number, code: string) => ({ status, body: { ok: false, code, message: 'Try later.' } });

const emit = socket.emit.getMockImplementation()!;
socket.emit.mockImplementation((event: string, ...args: unknown[]) => {
  if (event === 'hall:sync') {
    const ack = args[args.length - 1] as (result: unknown) => void;
    queueMicrotask(() => ack({ ok: true, data: { epoch: 'e1', revisions: { tables: 1, friends: 1, preferences: 1 } } }));
  }
  return emit(event, ...args);
});

describe('088D2 review: a visibility write needs a choice that was on screen', () => {
  let stub: ReturnType<typeof installAppStub>;
  let user: UserEvent;

  beforeEach(() => {
    socket.reset();
    window.localStorage.clear();
    Object.assign(scene, { title: null, tap: null });
    window.scrollTo = vi.fn();
    stub = installAppStub();
    user = userEvent.setup();
    const lobby = { status: 200, body: { ...fixtureLobby, publicRooms: [hallRoom] } };
    stub.setRoute('GET', '/api/rooms', lobby);
    stub.setRoute('GET', '/api/rooms?*', lobby);
    stub.setRoute('GET', '/api/rooms/hall-rooms', { status: 200, body: { ok: true, rooms: [hallRoom] } });
    stub.setRoute('GET', '/api/rooms/hall-seating?*', () => ({
      status: 200,
      body: { ok: true, stamp: stamp(), mapVersion: 2, tables: [{ roomId: ROOM_ID, anchorId: 'L1', seats: [] }] },
    }));
    stub.setRoute('GET', '/api/users/hall-preferences', () => prefs());
    stub.setRoute('PUT', '/api/users/hall-visibility', () => prefs('public'));
    stub.setRoute('GET', '/api/social/friends', () => ({ status: 200, body: { ok: true, stamp: stamp(), friends: [] } }));
    stub.setRoute('GET', '/api/users/study-plan', { status: 200, body: { ok: true, plan: { version: 0, items: [], currentId: null } } });
    stub.setRoute('GET', `/api/rooms/${ROOM_ID}/preview`, () => ({
      status: 200, body: fixturePreview({ roomId: ROOM_ID, preview: { previewEnabled: true } }),
    }));
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  const writes = () => stub.calls.filter((c) => c.method === 'PUT' && c.path === '/api/users/hall-visibility');
  const joins = () => stub.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/join'));
  const sit = () => screen.getByRole('button', { name: 'Sit down' });

  async function openPreview() {
    renderAt('/explore');
    await user.click(await screen.findByRole('button', { name: '3D hall' }));
    await waitFor(() => expect(scene.title).toBe(hallRoom.title));
    await act(async () => scene.tap!('L1'));
    await screen.findByRole('button', { name: 'Sit down' });
  }

  async function failThenSit(first: 'Sit down' | 'Watch silently') {
    let recovered = false;
    stub.setRoute('GET', '/api/users/hall-preferences', () => (recovered ? prefs() : fail(503, 'HALL_UNAVAILABLE')));
    stub.setRoute('POST', `/api/rooms/${ROOM_ID}/join`, () => fail(first === 'Sit down' ? 429 : 500, 'RATE_LIMITED'));
    await openPreview();
    recovered = true;
    await user.click(screen.getByRole('button', { name: first }));
    await screen.findByRole('alert');
    expect(await screen.findByRole('radio', { name: 'Public' })).toBeChecked();
    expect(writes()).toHaveLength(0);
    await waitFor(() => expect(sit()).toBeEnabled());
    await user.click(sit());
    await waitFor(() => expect(writes()).toHaveLength(1));
  }

  it('shows the radios under the error after a refused Sit, before any write', async () => {
    await failThenSit('Sit down');
  });

  it('shows the radios under the error after a failed Watch, before any write', async () => {
    await failThenSit('Watch silently');
  });

  it('writes nothing when the preferences arrive between the render and the click', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    stub.setRoute('GET', '/api/users/hall-preferences', async () => { await held; return prefs(); });
    stub.setRoute('POST', `/api/rooms/${ROOM_ID}/join`, () => fail(429, 'RATE_LIMITED'));
    await openPreview();
    const button = sit();
    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(screen.queryByRole('radio', { name: 'Public' })).not.toBeInTheDocument();
      button.click();
    });
    await waitFor(() => expect(joins()).toHaveLength(1));
    expect(writes()).toHaveLength(0);
  });

  it('writes nothing on entry from the room page', async () => {
    stub.setRoute('GET', `/api/rooms/${fixturePublicRoom.slug}/preview`, {
      status: 200, body: fixturePreview({ preview: { previewEnabled: true } }),
    });
    stub.setRoute('POST', `/api/rooms/${fixturePublicRoom.id}/join`, fail(429, 'RATE_LIMITED'));
    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await waitFor(() => expect(joins()).toHaveLength(1));
    expect(writes()).toHaveLength(0);
    expect(sent(socket, 'room:join')).toHaveLength(0);
  });

  it('explains only the selected option and announces the change', async () => {
    await openPreview();
    const text = await screen.findByText(/eligible signed-in learner/);
    expect(text).toHaveAttribute('aria-live', 'polite');
    expect(text).not.toHaveTextContent(/without a name/);
    await user.click(screen.getByRole('radio', { name: 'Private' }));
    expect(text).toHaveTextContent(/without a name.*friends do not see your table/);
    expect(text).not.toHaveTextContent(/eligible/);
    expect(screen.getByText(/You can change this later under Friends\./)).toBeInTheDocument();
    expect(screen.getByText(/including silent watchers.*Mic and camera start off/)).toBeInTheDocument();
  });

  it('says an earlier Public setting may still apply when preferences cannot be read', async () => {
    stub.setRoute('GET', '/api/users/hall-preferences', () => fail(503, 'HALL_UNAVAILABLE'));
    await openPreview();
    expect(await screen.findByText(/earlier Public setting may still apply/)).toBeInTheDocument();
    expect(screen.queryByText(/keeps your name private/)).not.toBeInTheDocument();
  });
});
