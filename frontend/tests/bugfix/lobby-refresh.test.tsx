import React from 'react';
import { act, screen, waitFor } from '@testing-library/react';
import { render } from '../helpers/render';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import App from '../../src/App';
import StudyRoom from '../../src/pages/StudyRoom';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureKnowledgeFeed,
  fixtureLastSession,
  fixtureLobby,
  fixturePublicRoom,
  fixtureRoomJoinedPayload,
  fixtureTrendingTopics,
  fixtureUser,
} from '../helpers/fixtures';

const freshRoom = {
  ...fixturePublicRoom,
  id: 'room-fresh-007',
  title: '007 Fresh Room',
  slug: '007-fresh-room',
};

describe('bugfix/lobby-refresh', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    setAccessToken('bugfix-tok');
    stub = installFetchStub({
      'POST /api/auth/refresh': {
        status: 200,
        body: { ok: true, accessToken: 'bugfix-tok', user: fixtureUser },
      },
      'GET /api/auth/me': {
        status: 200,
        body: { ok: true, user: fixtureUser },
      },
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
      'GET /api/topics/trending': { status: 200, body: fixtureTrendingTopics },
      'GET /api/rooms/knowledge-feed': { status: 200, body: fixtureKnowledgeFeed },
      'POST /api/rooms/room-1/join': { status: 200, body: fixtureJoinResponse },
      'POST /api/rooms/room-1/leave': {
        status: 200,
        body: { ok: true, message: 'Left room successfully.' },
      },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('does not fetch GET /api/rooms when StudyRoom isActive={false}, and fetches updated lobby when isActive becomes true', async () => {
    const StudyRoomWithActive = StudyRoom as React.ComponentType<{
      currentUser: typeof fixtureUser | null;
      onRequireLogin?: () => void;
      isActive?: boolean;
    }>;

    const { rerender } = render(
      <StudyRoomWithActive currentUser={fixtureUser} onRequireLogin={() => {}} isActive={false} />,
    );

    // Allow any stray mount effect to settle
    await act(async () => {
      await Promise.resolve();
    });

    expect(stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/rooms')).toHaveLength(0);
    expect(
      stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/users/last-session'),
    ).toHaveLength(0);

    // Update stubbed lobby while hidden
    stub.setRoute('GET', '/api/rooms', {
      status: 200,
      body: {
        ...fixtureLobby,
        publicRooms: [...fixtureLobby.publicRooms, freshRoom],
      },
    });

    rerender(
      <StudyRoomWithActive currentUser={fixtureUser} onRequireLogin={() => {}} isActive={true} />,
    );

    expect(await screen.findByText('007 Fresh Room')).toBeInTheDocument();
    expect(stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/rooms')).toHaveLength(1);
    expect(
      stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/users/last-session'),
    ).toHaveLength(1);
  });

  it('refetches lobby in App when navigating Study Room -> Explore -> Study Room without clicking Refresh', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Enter app from Landing after bootstrap
    const enterBtns = await screen.findAllByRole('button', { name: /Enter App/i });
    await user.click(enterBtns[0]);
    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();

    // Open Study Room
    const studyBtns = screen.getAllByRole('button', { name: /Study Room/i });
    await user.click(studyBtns[0]);
    expect(await screen.findByText('Live rooms available right now')).toBeInTheDocument();
    expect(screen.queryByText('007 Fresh Room')).not.toBeInTheDocument();

    // Navigate to Explore
    const exploreBtns = screen.getAllByRole('button', { name: /Explore/i });
    await user.click(exploreBtns[0]);
    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();

    // Someone else creates a room while user is on Explore
    stub.setRoute('GET', '/api/rooms', {
      status: 200,
      body: {
        ...fixtureLobby,
        publicRooms: [...fixtureLobby.publicRooms, freshRoom],
      },
    });

    // Return to Study Room — new room should appear without clicking Refresh
    await user.click(screen.getAllByRole('button', { name: /Study Room/i })[0]);
    expect(await screen.findByText('007 Fresh Room')).toBeInTheDocument();
  });

  it('refetches GET /api/rooms exactly once after joining, then Leave and Skip', async () => {
    const user = userEvent.setup();
    render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />);

    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    const callsBeforeJoin = stub.calls.filter(
      (c) => c.method === 'GET' && c.path === '/api/rooms',
    ).length;
    expect(callsBeforeJoin).toBe(1);

    await user.click(screen.getByRole('button', { name: /^Join room$/i }));
    await act(async () => {
      fakeSocket.trigger('room:joined', fixtureRoomJoinedPayload);
    });

    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
    expect(await screen.findByText('Quick Post-Session Check')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Skip$/i }));

    await waitFor(() => {
      expect(screen.getByText('Live rooms available right now')).toBeInTheDocument();
    });

    // Let any duplicate refetch settle
    await act(async () => {
      await Promise.resolve();
    });

    const callsAfterLeave = stub.calls.filter(
      (c) => c.method === 'GET' && c.path === '/api/rooms',
    ).length;
    expect(callsAfterLeave).toBe(callsBeforeJoin + 1);
  });

  it('refetches GET /api/rooms exactly once after room:closed', async () => {
    const user = userEvent.setup();
    render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />);

    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    const callsBeforeJoin = stub.calls.filter(
      (c) => c.method === 'GET' && c.path === '/api/rooms',
    ).length;

    await user.click(screen.getByRole('button', { name: /^Join room$/i }));
    await act(async () => {
      fakeSocket.trigger('room:joined', fixtureRoomJoinedPayload);
    });

    await act(async () => {
      fakeSocket.trigger('room:closed', {
        roomId: 'room-1',
        closedByUserId: fixtureUser.id,
        message: 'The room host has closed this room.',
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Live rooms available right now')).toBeInTheDocument();
    });

    await act(async () => {
      await Promise.resolve();
    });

    const callsAfterClose = stub.calls.filter(
      (c) => c.method === 'GET' && c.path === '/api/rooms',
    ).length;
    expect(callsAfterClose).toBe(callsBeforeJoin + 1);
  });
});
