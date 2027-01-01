import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomSeating } from '@nexus/contracts';
import { createFakeSocket } from '../helpers/fake-socket';

const socket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => socket }));

import { DEFAULT_APPEARANCE } from '../../src/features/hall-avatar';
import { installAppStub, renderAt, ROOM_PATH, sent, snapshotWith } from '../helpers/app';
import { fixtureJoinResponse, fixturePreview, fixtureUser } from '../helpers/fixtures';
import { enterThroughPreview } from '../helpers/entry';

const { room, sessionId } = fixtureJoinResponse;
const entry = { state: 'pending', roomId: room.id, sessionId, seatId: 's01', seatRevision: 4 };
const seating: RoomSeating = {
  roomId: room.id,
  sessionId,
  seatRevision: 5,
  seats: [{
    seatId: 's01', userId: fixtureUser.id, connected: true,
    look: { catalogVersion: 1, revision: 0, appearance: DEFAULT_APPEARANCE as RoomSeating['seats'][number]['look']['appearance'] },
  }],
};

describe('088D2 admission', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    socket.reset();
    stub = installAppStub();
    const preview = { status: 200, body: fixturePreview({ preview: { previewEnabled: true } }) };
    stub.setRoute('GET', `/api/rooms/${room.slug}/preview`, preview);
    stub.setRoute('GET', `/api/rooms/${room.id}/preview`, preview);
    stub.setRoute('POST', `/api/rooms/${room.id}/join`, {
      status: 200, body: { ...fixtureJoinResponse, entry },
    });
  });
  afterEach(() => { vi.useRealTimers(); stub.restore(); });

  async function begin() {
    renderAt(ROOM_PATH);
    await enterThroughPreview(userEvent.setup());
    await waitFor(() => expect(sent(socket, 'room:join')).toHaveLength(1));
    return sent(socket, 'room:join')[0] as { requestId: string };
  }

  it('keeps Preview until the matching connected seat and accepts the event if the ack is lost', async () => {
    const { requestId } = await begin();
    expect(requestId).toMatch(/^[a-f0-9-]{36}$/);
    expect(stub.calls.find((c) => c.method === 'POST' && c.path.endsWith('/join'))?.jsonBody)
      .toEqual({ silent: false, requestId });
    expect(screen.queryByText('Live Chat')).not.toBeInTheDocument();

    await act(async () => {
      socket.trigger('room:snapshot', snapshotWith({ entryRequestId: 'other', seating }));
      socket.trigger('room:snapshot', snapshotWith({
        entryRequestId: requestId, seating: { ...seating, seats: [{ ...seating.seats[0], connected: false }] },
      }));
      socket.trigger('room:snapshot', snapshotWith({ entryRequestId: requestId, seating: { ...seating, sessionId: 'other' } }));
    });
    expect(screen.queryByText('Live Chat')).not.toBeInTheDocument();
    await act(async () => socket.trigger('room:snapshot', snapshotWith({ entryRequestId: requestId, seating })));
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    expect(sent(socket, 'room:join')).toHaveLength(1);
  });

  it('cancels the owned pending entry and ignores a late accepted reply', async () => {
    const { requestId } = await begin();
    stub.setRoute('DELETE', `/api/library/entries/${requestId}`, {
      status: 200, body: { ok: true, entry: { state: 'released', requestId } },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Cancel entry' }));
    await waitFor(() => expect(stub.calls.some((c) => c.method === 'DELETE' && c.path === `/api/library/entries/${requestId}`)).toBe(true));
    await act(async () => socket.answerJoin(snapshotWith({ entryRequestId: requestId, seating })));
    expect(screen.queryByText('Live Chat')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Join room' })).toBeEnabled();
  });

  it('uses the owned read when both snapshot copies are lost and retries with the same ID', async () => {
    const { requestId } = await begin();
    stub.setRoute('GET', `/api/library/entries/${requestId}`, {
      status: 200, body: { ok: true, entry: { ...entry, state: 'seated', requestId } },
    });
    // Lose the transport before either copy reaches this tab.
    await act(async () => {
      socket.connected = false;
      socket.trigger('disconnect', 'transport close');
    });
    await waitFor(() => expect(sent(socket, 'room:join')).toHaveLength(2));
    expect(stub.calls.some((c) => c.method === 'GET' && c.path === `/api/library/entries/${requestId}`)).toBe(true);
    expect(sent(socket, 'room:join')[1]).toMatchObject({ requestId });
    expect(screen.queryByText('Live Chat')).not.toBeInTheDocument();
    await act(async () => socket.answerJoin(snapshotWith({ entryRequestId: requestId, seating })));
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  });

  it('confirms Leave on the original socket and reports a peer tab', async () => {
    const { requestId } = await begin();
    await act(async () => socket.answerJoin(snapshotWith({ entryRequestId: requestId, seating })));
    await userEvent.click(await screen.findByRole('button', { name: /Leave (room|session)/i }));
    await waitFor(() => expect(sent(socket, 'room:leave')).toHaveLength(1));
    await act(async () => socket.answerAck('room:leave', { ok: true, data: { state: 'still_seated' } }));
    expect(await screen.findByText('Still seated in another tab.')).toBeInTheDocument();
    expect(sent(socket, 'room:join')).toHaveLength(1);
    expect(stub.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/leave'))).toHaveLength(0);
  });
});
