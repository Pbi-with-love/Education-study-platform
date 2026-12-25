import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ErrorCode } from '@nexus/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAdminRoutes } from '../helpers/admin';
import { answerJoin, installAppStub, renderAt, ROOM_PATH } from '../helpers/app';
import { createFakeSocket } from '../helpers/fake-socket';
import { fixturePreview } from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

let stub: ReturnType<typeof installAppStub>;
let media: ReturnType<typeof mockMedia>;

const PREVIEW = '/api/rooms/dsa-graph-sprint/preview';
const ENTRY = '/api/admin/rooms/room-1/entry';
const JOIN = '/api/rooms/room-1/join';
const BUTTON = 'Look into this room as an admin';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const refused = (code: ErrorCode = 'INVITE_REQUIRED') => ({
  status: 200,
  body: fixturePreview({ join: { allowed: false, code }, silent: { allowed: false, code }, preview: null }),
});

const passed = (code: ErrorCode = 'INVITE_REQUIRED') => ({
  status: 200,
  body: fixturePreview({ join: { allowed: false, code }, preview: { visibility: 'private' } }),
});

beforeEach(() => {
  fakeSocket.reset();
  window.localStorage.clear();
  media = mockMedia();
  stub = installAppStub();
  installAdminRoutes(stub);
});

afterEach(() => {
  media.restore();
  stub.restore();
});

const callsFor = (path: string, method?: string) =>
  stub.calls.filter((c) => c.path === path && (!method || c.method === method));

async function submitAdminReason(user: ReturnType<typeof userEvent.setup>, reason = 'Checking report') {
  await user.click(await screen.findByRole('button', { name: BUTTON }));
  const dialog = screen.getByRole('dialog', { name: 'Look into this room as an admin?' });
  await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), reason);
  await user.click(within(dialog).getByRole('button', { name: 'Enter and log' }));
}

describe('Spec 058 AC4: Admin entry cancellation and double-submit guard', () => {
  it('prevents late entry when navigating Back during admin entry request', async () => {
    const user = userEvent.setup();
    const entryGate = deferred<{ status: number; body: unknown }>();
    stub.setRoute('GET', PREVIEW, refused());
    stub.setRoute('POST', ENTRY, () => entryGate.promise);

    renderAt(ROOM_PATH);
    await submitAdminReason(user);
    await waitFor(() => expect(callsFor(ENTRY, 'POST')).toHaveLength(1));

    // Browser Back to /rooms while entry is still pending
    act(() => {
      window.history.pushState(null, '', '/rooms');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(window.location.pathname).toBe('/rooms'));

    await act(async () => {
      entryGate.resolve({ status: 201, body: { ok: true, slug: 'dsa-graph-sprint', expiresAt: '2026-12-25T14:00:00.000Z' } });
    });

    await new Promise((r) => setTimeout(r, 50));
    expect(callsFor(JOIN, 'POST')).toHaveLength(0);
    expect(screen.queryByText('Live Chat')).not.toBeInTheDocument();
  });

  it('prevents late entry when leaving the page during admin entry request', async () => {
    const user = userEvent.setup();
    const entryGate = deferred<{ status: number; body: unknown }>();
    stub.setRoute('GET', PREVIEW, refused());
    stub.setRoute('POST', ENTRY, () => entryGate.promise);

    const view = renderAt(ROOM_PATH);
    await submitAdminReason(user);
    await waitFor(() => expect(callsFor(ENTRY, 'POST')).toHaveLength(1));

    // Navigate away to Explore while entry request is still in flight
    act(() => {
      window.history.pushState(null, '', '/explore');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(window.location.pathname).toBe('/explore'));

    await act(async () => {
      entryGate.resolve({ status: 201, body: { ok: true, slug: 'dsa-graph-sprint', expiresAt: '2026-12-25T14:00:00.000Z' } });
    });

    await new Promise((r) => setTimeout(r, 50));
    expect(callsFor(JOIN, 'POST')).toHaveLength(0);
    expect(screen.queryByText('Live Chat')).not.toBeInTheDocument();
    view.unmount();
  });

  it('prevents late entry when changing rooms during admin entry request', async () => {
    const user = userEvent.setup();
    const entryGate = deferred<{ status: number; body: unknown }>();
    stub.setRoute('GET', PREVIEW, refused());
    stub.setRoute('GET', '/api/rooms/other-room/preview', {
      status: 200,
      body: fixturePreview({ roomId: 'room-2', preview: { slug: 'other-room', title: 'Other Room' } }),
    });
    stub.setRoute('POST', ENTRY, () => entryGate.promise);

    renderAt(ROOM_PATH);
    await submitAdminReason(user);
    await waitFor(() => expect(callsFor(ENTRY, 'POST')).toHaveLength(1));

    // Change route to another room
    act(() => {
      window.history.pushState(null, '', '/rooms/other-room');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByText('Other Room')).toBeInTheDocument();

    await act(async () => {
      entryGate.resolve({ status: 201, body: { ok: true, slug: 'dsa-graph-sprint', expiresAt: '2026-12-25T14:00:00.000Z' } });
    });

    await new Promise((r) => setTimeout(r, 50));
    expect(callsFor(JOIN, 'POST')).toHaveLength(0);
    expect(screen.queryByText('Live Chat')).not.toBeInTheDocument();
  });

  it('guards repeated activation through the entire join and allows only one audit entry', async () => {
    const user = userEvent.setup();
    const joinGate = deferred<{ status: number; body: unknown }>();
    stub.setRoute('GET', PREVIEW, refused(), refused());
    stub.setRoute('POST', ENTRY, {
      status: 201,
      body: { ok: true, slug: 'dsa-graph-sprint', expiresAt: '2026-12-25T14:00:00.000Z' },
    });
    stub.setRoute('POST', JOIN, () => joinGate.promise);

    renderAt(ROOM_PATH);
    await submitAdminReason(user);

    // Entry resolved and join is now in flight; the admin entry trigger must stay disabled
    await waitFor(() => expect(callsFor(JOIN, 'POST')).toHaveLength(1));
    const trigger = screen.queryByRole('button', { name: BUTTON });
    if (trigger) {
      expect(trigger).toBeDisabled();
    }
    expect(callsFor(ENTRY, 'POST')).toHaveLength(1);

    await act(async () => {
      joinGate.resolve({
        status: 200,
        body: { ok: true, room: { id: 'room-1', title: 'DSA - Graph Sprint', slug: 'dsa-graph-sprint', roomType: 'focus', visibility: 'private', status: 'active' }, sessionId: 'sess-1', messages: [] },
      });
    });
    await answerJoin(fakeSocket, { isLurker: true });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    expect(callsFor(ENTRY, 'POST')).toHaveLength(1);
  });

  it('allows retry after admin entry failure and keeps mic off during silent admin visit (056)', async () => {
    const user = userEvent.setup();
    // Even if user preferences have mic/camera enabled, admin silent visit must NOT turn them on
    window.localStorage.setItem('nexus:pref:microphone', 'true');
    window.localStorage.setItem('nexus:pref:camera', 'true');

    stub.setRoute('GET', PREVIEW, refused(), passed());
    stub.setRoute(
      'POST',
      ENTRY,
      { status: 500, body: { ok: false, code: 'INTERNAL' } },
      { status: 201, body: { ok: true, slug: 'dsa-graph-sprint', expiresAt: '2026-12-25T14:00:00.000Z' } },
    );

    renderAt(ROOM_PATH);
    await submitAdminReason(user, 'First try');
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    // Retry from the open dialog
    const dialog = screen.getByRole('dialog', { name: 'Look into this room as an admin?' });
    await user.click(within(dialog).getByRole('button', { name: 'Enter and log' }));

    await answerJoin(fakeSocket, { isLurker: true });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    expect(callsFor(ENTRY, 'POST')).toHaveLength(2);
    expect(media.getUserMedia).not.toHaveBeenCalled();
  });
});
