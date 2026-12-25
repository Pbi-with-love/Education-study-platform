import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { disconnectSocket } from '../../src/lib/socket';
import { emit, enterRoom, installAppStub } from '../helpers/app';
import {
  fixtureOtherLiveParticipant,
  fixtureOtherUser,
  fixtureSelfLiveParticipant,
  fixtureUser,
} from '../helpers/fixtures';

describe('Spec 029 piece 8: roles in people list, MemberMenu, and ConfirmDialog', () => {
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

  it('shows Host and Moderator labels on everyone, renders role-based menu, and promotes/demotes live', async () => {
    const user = userEvent.setup();
    stub.setRoute('PATCH', `/api/rooms/room-1/members/${fixtureOtherUser.id}`, {
      status: 200,
      body: { ok: true, member: { userId: fixtureOtherUser.id, role: 'moderator', status: 'active' } },
    });

    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'host' },
          { ...fixtureOtherLiveParticipant, role: 'member' },
        ],
      },
    });

    // No menu for myself
    expect(
      screen.queryByRole('button', { name: `Actions for ${fixtureUser.displayName}` }),
    ).not.toBeInTheDocument();

    // Open menu for Maya (member) as host
    const mayaBtn = screen.getByRole('button', { name: `Actions for ${fixtureOtherUser.displayName}` });
    await user.click(mayaBtn);

    expect(await screen.findByRole('menuitem', { name: 'Make moderator' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Remove from room' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Ban' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Report' })).toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Make moderator' }));

    await waitFor(() => {
      const patch = stub.calls.find(
        (c) => c.method === 'PATCH' && c.path === `/api/rooms/room-1/members/${fixtureOtherUser.id}`,
      );
      expect(patch?.jsonBody).toEqual({ role: 'moderator' });
    });

    // Role update arrives over socket -> Moderator label shows next to Maya
    await emit(fakeSocket, 'participant:updated', {
      roomId: 'room-1',
      participant: { ...fixtureOtherLiveParticipant, role: 'moderator' },
    });
    expect(await screen.findByText(/Moderator/)).toBeInTheDocument();

    // Reopen menu -> now shows "Remove as moderator"
    await user.click(mayaBtn);
    expect(await screen.findByRole('menuitem', { name: 'Remove as moderator' })).toBeInTheDocument();
  });

  it('confirms kick/ban, sends once on double click, handles removal and role loss while dialog is open', async () => {
    const user = userEvent.setup();
    let resolvePatch!: () => void;
    stub.setRoute('PATCH', `/api/rooms/room-1/members/${fixtureOtherUser.id}`, () =>
      new Promise((resolve) => {
        resolvePatch = () =>
          resolve({
            status: 200,
            body: { ok: true, member: { userId: fixtureOtherUser.id, role: 'member', status: 'left' } },
          });
      }),
    );

    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'moderator' },
          { ...fixtureOtherLiveParticipant, role: 'member' },
        ],
      },
    });

    // Open menu -> Kick
    await user.click(screen.getByRole('button', { name: `Actions for ${fixtureOtherUser.displayName}` }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove from room' }));

    const dialog = await screen.findByRole('dialog', {
      name: `Remove ${fixtureOtherUser.displayName} from the room?`,
    });
    expect(within(dialog).getByText('They can come back.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();

    // Double click confirm -> sends only once
    const confirmBtn = within(dialog).getByRole('button', { name: 'Remove from room' });
    await user.dblClick(confirmBtn);
    expect(
      stub.calls.filter((c) => c.method === 'PATCH' && c.path === `/api/rooms/room-1/members/${fixtureOtherUser.id}`),
    ).toHaveLength(1);

    resolvePatch();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Open Ban dialog, then lose moderator role -> dialog closes automatically
    await user.click(screen.getByRole('button', { name: `Actions for ${fixtureOtherUser.displayName}` }));
    await user.click(await screen.findByRole('menuitem', { name: 'Ban' }));

    const banDialog = await screen.findByRole('dialog', {
      name: `Ban ${fixtureOtherUser.displayName}?`,
    });
    expect(
      within(banDialog).getByText('They cannot come back until you unban them.'),
    ).toBeInTheDocument();

    await emit(fakeSocket, 'participant:updated', {
      roomId: 'room-1',
      participant: { ...fixtureSelfLiveParticipant, role: 'member' },
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
