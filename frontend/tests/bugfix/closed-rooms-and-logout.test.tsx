import React from 'react';
import { screen } from '@testing-library/react';
import { render } from '../helpers/render';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import Sidebar from '../../src/components/layout/Sidebar';
import { StudyLobby } from '../../src/features/room/components/StudyLobby';
import StudyRoom from '../helpers/room';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureHistoryRoom,
  fixtureLastSession,
  fixtureLobby,
  fixtureUser,
} from '../helpers/fixtures';

function makeStudyLobbyProps(
  overrides: Partial<React.ComponentProps<typeof StudyLobby>> = {},
): React.ComponentProps<typeof StudyLobby> {
  // spread, so the object stays valid once the Lurk props are gone
  const lurkProps = { lurkModeRoomId: null, onLurkModeChange: vi.fn() };
  return {
    createForm: { title: '', topic: '', description: '' },
    onCreateFormChange: vi.fn(),
    onCreateRoom: vi.fn(),
    isCreatingRoom: false,
    roomStatusMessage: 'Select a room or create one to start.',
    errorMessage: '',
    lastSession: null,
    lobby: { publicRooms: [], history: [] },
    isLobbyLoading: false,
    isJoiningRoom: null,
    ...lurkProps,
    onReloadLobby: vi.fn(),
    onEnterRoom: vi.fn(),
    ...overrides,
  };
}

describe('bugfix/closed-rooms-and-logout', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    setAccessToken('bugfix-011-tok');
    stub = installFetchStub({
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
      [`POST /api/rooms/${fixtureHistoryRoom.id}/join`]: {
        status: 409,
        body: { ok: false, message: 'This room is closed.' },
      },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('renders a disabled Closed button instead of Rejoin room for a closed history room', async () => {
    const user = userEvent.setup();
    const onEnterRoom = vi.fn();

    render(
      <StudyLobby
        {...makeStudyLobbyProps({
          lobby: {
            publicRooms: [],
            history: [{ ...fixtureHistoryRoom, status: 'archived' }],
          },
          onEnterRoom,
        })}
      />,
    );

    expect(screen.queryByRole('button', { name: /rejoin room/i })).not.toBeInTheDocument();

    const closedButton = screen.getByRole('button', { name: /^closed$/i });
    expect(closedButton).toBeDisabled();

    await user.click(closedButton);
    expect(onEnterRoom).not.toHaveBeenCalled();
  });

  it('renders Rejoin room and calls onEnterRoom for an active history room', async () => {
    const user = userEvent.setup();
    const onEnterRoom = vi.fn();

    render(
      <StudyLobby
        {...makeStudyLobbyProps({
          lobby: {
            publicRooms: [],
            history: [{ ...fixtureHistoryRoom, status: 'active' }],
          },
          onEnterRoom,
        })}
      />,
    );

    const rejoinButton = screen.getByRole('button', { name: /^rejoin room$/i });
    expect(rejoinButton).toBeEnabled();

    await user.click(rejoinButton);
    expect(onEnterRoom).toHaveBeenCalledTimes(1);
    expect(onEnterRoom).toHaveBeenCalledWith(fixtureHistoryRoom.id);
  });

  it('shows the 409 closed-room error message in the lobby without leaving it', async () => {
    const user = userEvent.setup();

    render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />);

    const rejoinButton = await screen.findByRole('button', { name: /^rejoin room$/i });
    await user.click(rejoinButton);

    expect(await screen.findByText('This room is closed.')).toBeInTheDocument();
    expect(screen.getByText('Open study rooms')).toBeInTheDocument();
  });

  it('calls onLogout once when clicking the desktop Sidebar Log out button', async () => {
    const user = userEvent.setup();
    const setScreen = vi.fn();
    const onLogout = vi.fn();

    render(
      <Sidebar currentScreen="dashboard" setScreen={setScreen} onLogout={onLogout} />,
    );

    const logoutButton = screen.getByRole('button', { name: /^log out$/i });
    await user.click(logoutButton);

    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});
