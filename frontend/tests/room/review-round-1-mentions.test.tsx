import React from 'react';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomSnapshot } from '@nexus/contracts';
import { createFakeSocket } from '../helpers/fake-socket';
import { render } from '../helpers/render';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import StudyRoom from '../helpers/room';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';
import { joinFromLobby } from '../helpers/entry';

describe('Spec 039 review round 1 — Room mentions viewers', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    localStorage.clear();
    setAccessToken('tok-viewers');
    stub = installFetchStub({
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
      'POST /api/rooms/room-1/join': { status: 200, body: fixtureJoinResponse },
    });
  });

  afterEach(() => {
    stub.restore();
  });

  it('does not offer silent viewers as mention candidates even when viewerCount > 0', async () => {
    const user = userEvent.setup();
    const snapshot: RoomSnapshot = {
      ...fixtureSnapshot,
      participants: [fixtureSelfLiveParticipant],
      viewerCount: 4,
    };

    render(<StudyRoom currentUser={fixtureUser} />);
    await joinFromLobby(user);
    await waitFor(() => expect(fakeSocket.pendingAcks.some((a) => a.event === 'room:join')).toBe(true));
    act(() => {
      fakeSocket.answerJoin(snapshot);
    });
    await screen.findByText('Live Chat');

    const input = screen.getByRole('combobox', { name: 'Chat message' });
    await user.type(input, '@');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
