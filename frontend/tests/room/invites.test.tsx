import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { disconnectSocket } from '../../src/lib/socket';
import {
  answerJoin,
  emit,
  enterRoom,
  installAppStub,
  renderAt,
} from '../helpers/app';
import {
  fixtureJoinResponse,
  fixtureLobby,
  fixtureOtherLiveParticipant,
  fixturePreview,
  fixturePublicRoom,
  fixtureSelfLiveParticipant,
  fixtureUser,
} from '../helpers/fixtures';

const privateRoom = {
  ...fixturePublicRoom,
  id: 'room-priv',
  slug: 'private-sprint',
  title: 'Private Sprint',
  visibility: 'private' as const,
};

const sampleInvite = {
  id: 'inv-1',
  code: 'abc123xyz',
  expiresAt: '2027-01-01T00:00:00.000Z',
};

describe('Spec 029 piece 7: Invite dialog, RoomActions, clipboard fallback, withdraw, auto-open', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    fakeSocket.reset();
    disconnectSocket();
    stub = installAppStub();
  });

  afterEach(() => {
    cleanup();
    stub.restore();
    disconnectSocket();
    window.history.pushState(null, '', '/');
  });

  it('public room: any member sees Invite and copies the plain room link', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'member' },
          { ...fixtureOtherLiveParticipant, role: 'host' },
        ],
      },
    });

    await user.click(screen.getByRole('button', { name: /^More$/i }));
    await user.click(await screen.findByRole('menuitem', { name: /^Invite$/i }));

    const dialog = await screen.findByRole('dialog', { name: /Invite people/i });
    expect(within(dialog).getByText('Everyone can join with this link.')).toBeInTheDocument();
    const expectedUrl = `${window.location.origin}/rooms/${fixturePublicRoom.slug}`;
    expect(within(dialog).getByDisplayValue(expectedUrl)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /^Copy link$/i }));
    expect(writeText).toHaveBeenCalledWith(expectedUrl);
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
  });

  it('private room: member does not see Invite; host creates, copies, handles clipboard refusal, and withdraws link', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    stub.setRoute('GET', `/api/rooms/${privateRoom.slug}/preview`, {
      status: 200,
      body: {
        ...fixturePreview({
          preview: { slug: privateRoom.slug, title: privateRoom.title, visibility: 'private' },
        }),
        roomId: privateRoom.id,
      },
    });
    stub.setRoute('POST', `/api/rooms/${privateRoom.id}/join`, {
      status: 200,
      body: { ...fixtureJoinResponse, room: privateRoom },
    });

    let invites = [sampleInvite];
    stub.setRoute('GET', `/api/rooms/${privateRoom.id}/access`, () => ({
      status: 200,
      body: { ok: true, invites, moderators: [], banned: [] },
    }));
    stub.setRoute('POST', `/api/rooms/${privateRoom.id}/invites`, () => {
      const created = { id: 'inv-2', code: 'fresh999', expiresAt: '2027-01-08T00:00:00.000Z' };
      invites = [created, ...invites];
      return { status: 201, body: { ok: true, invite: created } };
    });
    stub.setRoute('DELETE', '/api/invites/inv-2', () => {
      invites = invites.filter((i) => i.id !== 'inv-2');
      return { status: 200, body: { ok: true } };
    });

    renderAt(`/rooms/${privateRoom.slug}`);
    await user.click(await screen.findByRole('button', { name: /^Join room$/i }));
    await answerJoin(fakeSocket, {
      roomId: privateRoom.id,
      participants: [{ ...fixtureSelfLiveParticipant, role: 'host' }],
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^More$/i }));
    await user.click(await screen.findByRole('menuitem', { name: /^Invite$/i }));
    const dialog = await screen.findByRole('dialog', { name: /Invite people/i });
    expect(
      within(dialog).getByText('Anyone with this link can join for 7 days, or until you withdraw it.'),
    ).toBeInTheDocument();

    const initialUrl = `${window.location.origin}/rooms/${privateRoom.slug}?invite=${sampleInvite.code}`;
    expect(await within(dialog).findByDisplayValue(initialUrl)).toBeInTheDocument();

    // Create invite link -> appears and copies automatically
    await user.click(within(dialog).getByRole('button', { name: /Create invite link/i }));
    const freshUrl = `${window.location.origin}/rooms/${privateRoom.slug}?invite=fresh999`;
    expect(await within(dialog).findByDisplayValue(freshUrl)).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(freshUrl);

    // Refused clipboard shows manual copy instruction
    writeText.mockRejectedValueOnce(new Error('Denied'));
    const copyButtons = within(dialog).getAllByRole('button', { name: /^Copy link$/i });
    await user.click(copyButtons[0]);
    expect(
      await within(dialog).findByText(/Press (Ctrl|Command)\+C to copy/),
    ).toBeInTheDocument();

    // Withdraw asks first, then removes link and returns focus to Create invite link
    const withdrawButtons = within(dialog).getAllByRole('button', { name: /^Withdraw$/i });
    await user.click(withdrawButtons[0]);

    const confirm = await screen.findByRole('dialog', { name: /Withdraw this link\?/i });
    expect(
      within(confirm).getByText(
        'People who already joined can stay. Nobody else can use this link.',
      ),
    ).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: /^Withdraw$/i }));

    await waitFor(() => {
      expect(within(dialog).queryByDisplayValue(freshUrl)).not.toBeInTheDocument();
    });
    expect(within(dialog).getByRole('button', { name: /Create invite link/i })).toHaveFocus();

    // Losing staff role closes the private Invite dialog
    await emit(fakeSocket, 'participant:updated', {
      roomId: privateRoom.id,
      participant: { ...fixtureSelfLiveParticipant, role: 'member' },
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Invite people/i })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /^Invite$/i })).not.toBeInTheDocument();
  });

  it('auto-opens Invite dialog once after creating a private room from the lobby', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/rooms', { status: 200, body: fixtureLobby });
    stub.setRoute('POST', '/api/rooms', { status: 201, body: { ok: true, room: privateRoom } });
    stub.setRoute('POST', `/api/rooms/${privateRoom.id}/join`, {
      status: 200,
      body: { ...fixtureJoinResponse, room: privateRoom },
    });
    stub.setRoute('GET', `/api/rooms/${privateRoom.id}/access`, {
      status: 200,
      body: { ok: true, invites: [], moderators: [], banned: [] },
    });

    renderAt('/rooms');
    await user.type(await screen.findByLabelText(/Room title/i), 'Private Sprint');
    await user.click(screen.getByLabelText(/^Private/i));
    await user.click(screen.getByRole('button', { name: /Create room and enter/i }));

    await answerJoin(fakeSocket, {
      roomId: privateRoom.id,
      participants: [
        {
          ...fixtureSelfLiveParticipant,
          userId: fixtureUser.id,
          role: 'host',
        },
      ],
    });

    const dialog = await screen.findByRole('dialog', { name: /Invite people/i });
    expect(await within(dialog).findByText('No invite links yet.')).toBeInTheDocument();

    // Close dialog via Escape
    await act(async () => {
      await user.keyboard('{Escape}');
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Invite people/i })).not.toBeInTheDocument();
    });
  });
});
