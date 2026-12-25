import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ErrorCode } from '@nexus/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminSessionUser, installAdminRoutes } from '../helpers/admin';
import { answerJoin, installAppStub, renderAt, ROOM_PATH } from '../helpers/app';
import { PREVIEW_MARKER } from '../helpers/entry';
import { createFakeSocket } from '../helpers/fake-socket';
import { fixturePreview } from '../helpers/fixtures';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

let stub: ReturnType<typeof installAppStub>;

const PREVIEW = '/api/rooms/dsa-graph-sprint/preview';
const ENTRY = '/api/admin/rooms/room-1/entry';
const BUTTON = 'Look into this room as an admin';
const LINE = 'Admin visit. This entry is logged with your reason.';
const LOGGED = 'Your visit is already logged. You can watch until its 2 hours are over.';
const BACK = "You can't watch this room any more. Open it again to enter a new reason.";

const refused = (code: ErrorCode) => ({
  status: 200,
  body: fixturePreview({ join: { allowed: false, code }, silent: { allowed: false, code }, preview: null }),
});
const passed = (code: ErrorCode) => ({
  status: 200,
  body: fixturePreview({ join: { allowed: false, code }, preview: { visibility: 'private' } }),
});

beforeEach(() => {
  fakeSocket.reset();
  stub = installAppStub();
  installAdminRoutes(stub);
});

afterEach(() => stub.restore());

const sessionCalls = (path: string) => stub.calls.filter((call) => call.path === path);

async function enterWithReason(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: BUTTON }));
  const dialog = screen.getByRole('dialog', { name: 'Look into this room as an admin?' });
  expect(dialog).toHaveTextContent(
    'You enter as a silent viewer. The people inside see that someone is watching, but not who, and not that it is an admin.',
  );
  expect(dialog).toHaveTextContent('This visit is logged with your name and your reason. It is open for 2 hours.');
  await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Report says spam');
  await user.click(within(dialog).getByRole('button', { name: 'Enter and log' }));
}

async function enterLogged(user: ReturnType<typeof userEvent.setup>) {
  stub.setRoute('GET', PREVIEW, refused('INVITE_REQUIRED'), passed('INVITE_REQUIRED'));
  stub.setRoute('POST', ENTRY, { status: 201, body: { ok: true, slug: 'dsa-graph-sprint', expiresAt: '2026-12-25T14:00:00.000Z' } });
  renderAt(ROOM_PATH);
  await enterWithReason(user);
  await answerJoin(fakeSocket, { isLurker: true });
  expect(await screen.findByText('Live Chat')).toBeInTheDocument();
}

describe('the preview screen', () => {
  it.each(['BANNED', 'INVITE_REQUIRED', 'INVITE_INVALID'] as const)('%s: the button for an admin', async (code) => {
    stub.setRoute('GET', PREVIEW, refused(code));
    renderAt(ROOM_PATH);
    expect(await screen.findByRole('button', { name: BUTTON })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to rooms' })).toBeInTheDocument();
  });

  it.each(['BANNED', 'INVITE_REQUIRED', 'INVITE_INVALID'] as const)('%s: never for a user', async (code) => {
    stub.setRoute('GET', '/api/auth/me', { status: 200, body: { ok: true, user: { ...adminSessionUser, role: 'user' } } });
    stub.setRoute('GET', PREVIEW, refused(code));
    renderAt(ROOM_PATH);
    expect(await screen.findByRole('heading', { name: 'Study room' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: BUTTON })).not.toBeInTheDocument();
  });

  it.each(['ROOM_CLOSED', 'ROOM_NOT_FOUND'] as const)('%s: no button', async (code) => {
    stub.setRoute('GET', PREVIEW, refused(code));
    renderAt(ROOM_PATH);
    expect(await screen.findByRole('heading', { name: 'Study room' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: BUTTON })).not.toBeInTheDocument();
  });

  it('says after F5 that the visit is logged, and keeps joining refused', async () => {
    stub.setRoute('GET', PREVIEW, passed('INVITE_REQUIRED'));
    renderAt(ROOM_PATH);
    expect(await screen.findByText(LOGGED)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Join room' })).toBeDisabled();
    expect(screen.getByText('This room is private. You need an invite link.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: BUTTON })).not.toBeInTheDocument();
  });

  it.each([
    ['a public room', fixturePreview()],
    ['a full room', fixturePreview({ join: { allowed: false, code: 'ROOM_FULL' } })],
    ['a private room I am a member of', fixturePreview({ preview: { visibility: 'private' } })],
  ])('%s shows nothing extra', async (_name, body) => {
    stub.setRoute('GET', PREVIEW, { status: 200, body });
    renderAt(ROOM_PATH);
    await screen.findByText(PREVIEW_MARKER);
    expect(screen.queryByText(LOGGED)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: BUTTON })).not.toBeInTheDocument();
  });

  it('a user never sees the line', async () => {
    stub.setRoute('GET', '/api/auth/me', { status: 200, body: { ok: true, user: { ...adminSessionUser, role: 'user' } } });
    stub.setRoute('GET', PREVIEW, passed('INVITE_REQUIRED'));
    renderAt(ROOM_PATH);
    await screen.findByText(PREVIEW_MARKER);
    expect(screen.queryByText(LOGGED)).not.toBeInTheDocument();
  });
});

describe('entering', () => {
  it('logs the reason, then enters as a viewer with the line', async () => {
    const user = userEvent.setup();
    await enterLogged(user);
    expect(sessionCalls(ENTRY)[0].jsonBody).toEqual({ reason: 'Report says spam' });
    expect(sessionCalls('/api/rooms/room-1/join')[0].jsonBody).toMatchObject({ silent: true });
    expect(fakeSocket.emitted.find((e) => e.event === 'room:join')?.args[0]).toMatchObject({ lurk: true });
    expect(screen.getByText(LINE)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the line after "Watch silently" on a logged preview', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', PREVIEW, passed('BANNED'));
    renderAt(ROOM_PATH);
    await screen.findByText(LOGGED);
    await user.click(screen.getByRole('button', { name: 'Watch silently' }));
    await answerJoin(fakeSocket, { isLurker: true });
    expect(await screen.findByText(LINE)).toBeInTheDocument();
    expect(sessionCalls(ENTRY)).toEqual([]);
  });

  it('keeps the dialog and the reason when the entry is refused', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', PREVIEW, refused('BANNED'));
    stub.setRoute('POST', ENTRY, { status: 409, body: { ok: false, code: 'ROOM_CLOSED' } });
    renderAt(ROOM_PATH);
    await enterWithReason(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('This room is closed.');
    expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveValue('Report says spam');
  });

  it('entry logged but joining fails: the preview says it is logged, no second entry', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', PREVIEW, refused('INVITE_REQUIRED'), passed('INVITE_REQUIRED'));
    stub.setRoute('POST', ENTRY, { status: 201, body: { ok: true } });
    stub.setRoute('POST', '/api/rooms/room-1/join', { status: 500, body: { ok: false, code: 'INTERNAL' } });
    renderAt(ROOM_PATH);
    await enterWithReason(user);
    expect(await screen.findByText(LOGGED)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong on our side.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sessionCalls(ENTRY)).toHaveLength(1);
  });

  it('refused on the way back: lobby with the words for a new reason', async () => {
    const user = userEvent.setup();
    await enterLogged(user);
    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });
    await waitFor(() => expect(fakeSocket.pendingAcks.some((p) => p.event === 'room:join')).toBe(true), { timeout: 4_000 });
    await act(async () => {
      fakeSocket.answerLastAck('room:join', { ok: false, code: 'INVITE_REQUIRED' });
    });
    expect(await screen.findByText(BACK)).toBeInTheDocument();
    expect(screen.queryByText(LINE)).not.toBeInTheDocument();
  });
});

describe('"Report"', () => {
  const openMenus = async (user: ReturnType<typeof userEvent.setup>) => {
    const labels: string[] = [];
    for (const button of screen.queryAllByRole('button', { name: /^Actions for/ })) {
      await user.click(button);
      labels.push(...screen.queryAllByRole('menuitem').map((item) => item.textContent ?? ''));
      await user.keyboard('{Escape}');
    }
    return labels;
  };

  it('is in no menu during a logged visit', async () => {
    const user = userEvent.setup();
    await enterLogged(user);
    expect(await openMenus(user)).not.toContain('Report');
  });

  it('stays for an ordinary viewer, who sees no line either', async () => {
    const user = userEvent.setup();
    renderAt(ROOM_PATH);
    await screen.findByText(PREVIEW_MARKER);
    await user.click(screen.getByRole('button', { name: 'Watch silently' }));
    await answerJoin(fakeSocket, { isLurker: true });
    await screen.findByText('Live Chat');
    expect(await openMenus(user)).toContain('Report');
    expect(screen.queryByText(LINE)).not.toBeInTheDocument();
  });
});
