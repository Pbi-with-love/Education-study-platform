import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ErrorCode } from '@nexus/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAdminRoutes } from '../helpers/admin';
import { answerJoin, installAppStub, renderAt, ROOM_PATH } from '../helpers/app';
import { createFakeSocket } from '../helpers/fake-socket';
import { fixturePreview } from '../helpers/fixtures';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

let stub: ReturnType<typeof installAppStub>;

const PREVIEW_A = '/api/rooms/dsa-graph-sprint/preview';
const PREVIEW_B = '/api/rooms/other-room/preview';
const ENTRY_A = '/api/admin/rooms/room-1/entry';
const ENTRY_B = '/api/admin/rooms/room-2/entry';
const JOIN_A = '/api/rooms/room-1/join';
const JOIN_B = '/api/rooms/room-2/join';
const BUTTON = 'Look into this room as an admin';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const refused = (roomId: string, code: ErrorCode = 'INVITE_REQUIRED') => ({
  status: 200,
  body: fixturePreview({ roomId, join: { allowed: false, code }, silent: { allowed: false, code }, preview: null }),
});

beforeEach(() => {
  fakeSocket.reset();
  stub = installAppStub();
  installAdminRoutes(stub);
});

afterEach(() => {
  stub.restore();
});

const callsFor = (path: string, method?: string) =>
  stub.calls.filter((c) => c.path === path && (!method || c.method === method));

async function submitAdminReason(user: ReturnType<typeof userEvent.setup>, reason: string) {
  await user.click(await screen.findByRole('button', { name: BUTTON }));
  const dialog = screen.getByRole('dialog', { name: 'Look into this room as an admin?' });
  await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), reason);
  await user.click(within(dialog).getByRole('button', { name: 'Enter and log' }));
}

describe('Spec 058 regression: stale admin entry does not unlock newer room guard', () => {
  it('keeps room B entry button locked when room A entry resolves late while room B is entering', async () => {
    const user = userEvent.setup();
    const entryAGate = deferred<{ status: number; body: unknown }>();
    const entryBGate = deferred<{ status: number; body: unknown }>();

    stub.setRoute('GET', PREVIEW_A, refused('room-1'));
    stub.setRoute('GET', PREVIEW_B, refused('room-2'));
    stub.setRoute('POST', ENTRY_A, () => entryAGate.promise);
    stub.setRoute('POST', ENTRY_B, () => entryBGate.promise);
    stub.setRoute('POST', JOIN_B, {
      status: 200,
      body: {
        ok: true,
        room: {
          id: 'room-2',
          title: 'Other Room',
          slug: 'other-room',
          roomType: 'focus',
          visibility: 'private',
          status: 'active',
        },
        sessionId: 'sess-2',
        messages: [],
      },
    });

    // Start admin entry for Room A (held in flight)
    renderAt(ROOM_PATH);
    await submitAdminReason(user, 'Checking room A');
    await waitFor(() => expect(callsFor(ENTRY_A, 'POST')).toHaveLength(1));

    // Switch to Room B while Room A's entry request is still pending
    act(() => {
      window.history.pushState(null, '', '/rooms/other-room');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Start entering Room B (held in flight) -> entry button must be locked via isAdminEntering
    await submitAdminReason(user, 'Checking room B');
    await waitFor(() => expect(callsFor(ENTRY_B, 'POST')).toHaveLength(1));
    expect(screen.getByRole('button', { name: BUTTON, hidden: true })).toBeDisabled();

    // Room A's stale entry resolves late -> must NOT reset Room B's guard or unlock its button
    await act(async () => {
      entryAGate.resolve({
        status: 201,
        body: { ok: true, slug: 'dsa-graph-sprint', expiresAt: '2026-12-25T14:00:00.000Z' },
      });
    });

    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByRole('button', { name: BUTTON, hidden: true })).toBeDisabled();
    expect(callsFor(JOIN_A, 'POST')).toHaveLength(0);
    expect(callsFor(ENTRY_B, 'POST')).toHaveLength(1);

    // Release Room B entry -> enters Room B cleanly
    await act(async () => {
      entryBGate.resolve({
        status: 201,
        body: { ok: true, slug: 'other-room', expiresAt: '2026-12-25T14:00:00.000Z' },
      });
    });
    await answerJoin(fakeSocket, { isLurker: true, roomId: 'room-2' });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  });
});
