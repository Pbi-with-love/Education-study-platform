import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { RoomPreviewResponse } from '@nexus/contracts';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { setAccessToken } from '../../src/lib/http';
import {
  answerJoin,
  dropAndReturn,
  installAppStub,
  renderAt,
  ROOM_PATH,
  sent,
} from '../helpers/app';
import { enterThroughPreview, PREVIEW_MARKER } from '../helpers/entry';
import { fixtureHistoryRoom, fixtureJoinResponse, fixturePreview } from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';

const PREVIEW_PATH = '/api/rooms/dsa-graph-sprint/preview';
const WATCH_TEXT =
  'The room sees that someone is watching, but not who. You cannot write, react, speak or turn on your camera, and it does not count as study time.';

const joinButton = () => screen.getByRole('button', { name: 'Join room' });
const watchButton = () => screen.getByRole('button', { name: 'Watch silently' });
const camera = () => screen.getByRole('switch', { name: 'Camera' });
const microphone = () => screen.getByRole('switch', { name: 'Microphone' });

describe('spec 028: room preview', () => {
  let stub: ReturnType<typeof installAppStub>;
  let media: ReturnType<typeof mockMedia>;
  let user: UserEvent;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    stub = installAppStub();
    media = mockMedia();
    user = userEvent.setup();
  });

  afterEach(() => {
    vi.useRealTimers();
    toast.dismiss();
    media.restore();
    window.localStorage.clear();
    setAccessToken(null);
    stub.restore();
  });

  const previewRoute = (body: RoomPreviewResponse, path = PREVIEW_PATH) =>
    stub.setRoute('GET', path, { status: 200, body });
  const previewCalls = () => stub.calls.filter((c) => c.path === PREVIEW_PATH).length;
  const joinCalls = () => stub.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/join'));

  async function open(path = ROOM_PATH) {
    renderAt(path);
    expect(await screen.findByText(PREVIEW_MARKER)).toBeInTheDocument();
  }

  it('shows the room, its people and a timer counted down on the server clock', async () => {
    const serverTime = Date.now() - 60 * 60_000;
    previewRoute(
      fixturePreview({
        preview: {
          description: 'Dijkstra drills',
          state: 'focusing',
          phase: 'PROBLEM',
          serverTime,
          timer: {
            status: 'running',
            cycleType: 'focus',
            roomId: 'room-1',
            endsAt: serverTime + 19 * 60_000 + 52_000,
            remainingMs: 19 * 60_000 + 52_000,
          },
        },
      }),
    );
    await open();

    expect(screen.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeInTheDocument();
    for (const text of [
      'Hosted by Alex Rivera',
      'Dijkstra drills',
      'Algorithms',
      'Focusing',
      'Problem',
      '3 of 10 people online',
    ]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.getByText(/intermediate/i)).toBeInTheDocument();
    expect(screen.getByText(/^Focus$/)).toBeInTheDocument();
    expect(screen.getByText(/Focus, 19:(52|51|50) left/)).toBeInTheDocument();
    expect(screen.getByText(WATCH_TEXT)).toBeInTheDocument();
  });

  it('says "Chill room" for a room without phases and shows no timer row without a timer', async () => {
    previewRoute(fixturePreview({ preview: { phase: null, timer: null } }));
    await open();

    expect(screen.getByText('Chill room')).toBeInTheDocument();
    expect(screen.queryByText('Timer')).not.toBeInTheDocument();
  });

  it('refreshes every 5 seconds and keeps the old content when a refresh fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();
    const before = previewCalls();

    previewRoute(fixturePreview({ preview: { participantCount: 7 } }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(await screen.findByText('7 of 10 people online')).toBeInTheDocument();
    expect(previewCalls()).toBe(before + 1);

    stub.setRoute('GET', PREVIEW_PATH, { status: 500, body: { ok: false, message: 'Boom' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(screen.getByText('7 of 10 people online')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('disables Join with the reason for a full room and still lets me watch', async () => {
    previewRoute(fixturePreview({ join: { allowed: false, code: 'ROOM_FULL' } }));
    await open();

    expect(joinButton()).toBeDisabled();
    expect(joinButton()).toHaveAccessibleDescription('This room is full. You can still watch silently.');
    expect(watchButton()).toBeEnabled();
    expect(camera()).toBeDisabled();
    expect(microphone()).toBeDisabled();
  });

  it.each([
    ['ROOM_CLOSED', 'This room is closed.'],
    ['BANNED', 'You are banned from this room.'],
    ['INVITE_REQUIRED', 'This room is private. You need an invite link.'],
    ['INVITE_INVALID', 'This invite link no longer works. Ask the host for a new one.'],
  ] as const)('shows only the reason and the way back for %s', async (code, reason) => {
    const refused = { allowed: false, code };
    previewRoute(fixturePreview({ join: refused, silent: refused, preview: null }));
    renderAt(ROOM_PATH);

    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Back to rooms/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join room' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Watch silently' })).not.toBeInTheDocument();
    expect(screen.queryByText('DSA - Graph Sprint')).not.toBeInTheDocument();
    expect(window.location.pathname).toBe(ROOM_PATH);
  });

  it('says that a room cannot be found', async () => {
    stub.setRoute('GET', PREVIEW_PATH, {
      status: 404,
      body: { ok: false, code: 'ROOM_NOT_FOUND', message: 'Room not found.' },
    });
    renderAt(ROOM_PATH);

    expect(await screen.findByText('We could not find this room.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Back to rooms/i })).toBeInTheDocument();
  });

  it('offers to try again when the preview cannot be loaded', async () => {
    stub.setRoute(
      'GET',
      PREVIEW_PATH,
      { status: 500, body: { ok: false, message: 'Boom' } },
      { status: 200, body: fixturePreview() },
    );
    renderAt(ROOM_PATH);

    expect(await screen.findByText('We could not load this room.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(PREVIEW_MARKER)).toBeInTheDocument();
  });

  it('asks for no device, joins nothing and opens no socket before a click', async () => {
    await open();
    await user.click(camera());
    await user.click(microphone());

    expect(media.getUserMedia).not.toHaveBeenCalled();
    expect(joinCalls()).toHaveLength(0);
    expect(sent(fakeSocket, 'room:join')).toHaveLength(0);
  });

  it('starts with both switches off and asks only for what is on', async () => {
    await open();
    expect(camera()).not.toBeChecked();
    expect(microphone()).not.toBeChecked();

    await user.click(microphone());
    await enterThroughPreview(user);
    await answerJoin(fakeSocket);

    await waitFor(() => expect(media.getUserMedia).toHaveBeenCalledTimes(1));
    const constraints = media.getUserMedia.mock.calls[0][0];
    expect(constraints?.audio).toBeTruthy();
    expect(constraints?.video).toBeFalsy();
    expect(await screen.findByRole('button', { name: /^Mute microphone/i })).toBeInTheDocument();
  });

  it('remembers the last choice of both switches', async () => {
    await open();
    await user.click(camera());
    await user.click(screen.getByRole('button', { name: /Back to rooms/i }));
    await user.click(await screen.findByRole('button', { name: /^Join room$/i }));
    await screen.findByText(PREVIEW_MARKER);

    expect(camera()).toBeChecked();
    expect(microphone()).not.toBeChecked();
    await user.click(camera());
  });

  it('enters with a device off and says so when permission is refused', async () => {
    media.restore();
    media = mockMedia({ hold: true });
    await open();
    await user.click(camera());
    await enterThroughPreview(user);
    await answerJoin(fakeSocket);
    await waitFor(() => expect(media.pending).toHaveLength(1));

    await act(async () => {
      media.pending[0].deny();
    });

    expect(await screen.findByText(/permission denied/i)).toBeInTheDocument();
    expect(screen.getByText('Live Chat')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Turn camera on/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
  });

  it('disables both buttons while joining', async () => {
    stub.setRoute('POST', '/api/rooms/room-1/join', () => new Promise(() => {}));
    await open();
    await user.click(joinButton());

    expect(await screen.findByRole('button', { name: /Joining\.\.\./ })).toBeDisabled();
    expect(watchButton()).toBeDisabled();
  });

  it('enters as a viewer: silent join, lurk on the socket, also after a drop', async () => {
    await open();
    await user.click(microphone());
    await enterThroughPreview(user, { silent: true });
    await answerJoin(fakeSocket, { isLurker: true });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    expect(joinCalls()[0].jsonBody).toEqual({ silent: true });
    await dropAndReturn(fakeSocket, { isLurker: true });
    const joins = sent(fakeSocket, 'room:join');
    expect(joins).toHaveLength(2);
    for (const join of joins) expect(join).toMatchObject({ lurk: true });
    expect(media.getUserMedia).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
    window.localStorage.clear();
  });

  it('replaces /rooms/<id> with the slug without a new history entry', async () => {
    renderAt('/rooms/room-1');
    const length = window.history.length;

    await screen.findByText(PREVIEW_MARKER);
    await waitFor(() => expect(window.location.pathname).toBe(ROOM_PATH));
    expect(window.history.length).toBe(length);
    expect(screen.getByText(PREVIEW_MARKER)).toBeInTheDocument();
  });

  it('encodes a slug with path characters in the preview request', async () => {
    previewRoute(fixturePreview({ preview: { slug: 'a%2F..%2Fb' } }), '/api/rooms/a%252F..%252Fb/preview');
    renderAt('/rooms/a%252F..%252Fb');

    expect(await screen.findByText(PREVIEW_MARKER)).toBeInTheDocument();
    expect(stub.calls.some((c) => c.path === '/api/rooms/a%252F..%252Fb/preview')).toBe(true);
  });

  it('shows a refusal after the click as an alert and refreshes the preview', async () => {
    stub.setRoute('POST', '/api/rooms/room-1/join', {
      status: 409,
      body: { ok: false, code: 'ROOM_FULL', message: 'This room is full.' },
    });
    await open();
    const before = previewCalls();

    await user.click(joinButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(/full/i);
    await waitFor(() => expect(previewCalls()).toBeGreaterThan(before));
    expect(window.location.pathname).toBe(ROOM_PATH);
  });

  it('stays on the preview when the socket refuses the join', async () => {
    await open();
    const before = previewCalls();
    await user.click(joinButton());
    await waitFor(() => expect(sent(fakeSocket, 'room:join')).toHaveLength(1));

    await act(async () => {
      fakeSocket.answerLastAck('room:join', {
        ok: false,
        code: 'ROOM_FULL',
        message: 'This room is full.',
      });
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(/full/i);
    expect(screen.getByText(PREVIEW_MARKER)).toBeInTheDocument();
    expect(window.location.pathname).toBe(ROOM_PATH);
    await waitFor(() => expect(previewCalls()).toBeGreaterThan(before));
  });

  it('is what "Join room" in the old lobby opens: no Lurk box, nothing joined yet', async () => {
    renderAt('/rooms');
    const join = await screen.findByRole('button', { name: /^Join room$/i });
    expect(screen.queryByRole('checkbox', { name: /lurk|watch/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Live rooms/i)).not.toBeInTheDocument();
    expect(screen.getByText('Open study rooms')).toBeInTheDocument();

    await user.click(join);

    expect(await screen.findByText(PREVIEW_MARKER)).toBeInTheDocument();
    expect(window.location.pathname).toBe(ROOM_PATH);
    expect(joinCalls()).toHaveLength(0);
  });

  it('is skipped by "Rejoin room", which enters at once with the remembered switches', async () => {
    stub.setRoute('POST', `/api/rooms/${fixtureHistoryRoom.id}/join`, {
      status: 200,
      body: { ...fixtureJoinResponse, room: fixtureHistoryRoom },
    });
    await open();
    await user.click(microphone());
    await user.click(screen.getByRole('button', { name: /Back to rooms/i }));

    const history = await screen.findByRole('button', { name: /^Rejoin room$/i });
    await user.click(history);
    await answerJoin(fakeSocket, { roomId: fixtureHistoryRoom.id });

    await waitFor(() => expect(media.getUserMedia).toHaveBeenCalledTimes(1));
    expect(media.getUserMedia.mock.calls[0][0]?.audio).toBeTruthy();
    expect(screen.queryByText(PREVIEW_MARKER)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(window.location.pathname).toBe(`/rooms/${fixtureHistoryRoom.slug}`),
    );
    expect(within(document.body).getByText('Live Chat')).toBeInTheDocument();
  });
});
