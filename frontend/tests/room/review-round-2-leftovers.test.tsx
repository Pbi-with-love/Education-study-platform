import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { disconnectSocket } from '../../src/lib/socket';
import { answerJoin, emit, enterRoom, installAppStub, renderAt } from '../helpers/app';
import {
  fixtureJoinResponse,
  fixtureLobby,
  fixtureOtherLiveParticipant,
  fixtureOtherUser,
  fixturePublicRoom,
  fixtureSelfLiveParticipant,
  fixtureUser,
} from '../helpers/fixtures';

describe('Spec 029 leftovers: focus fallback, selection, cache clear on leave, reactions alignment', () => {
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

  it('closing auto-open Invite dialog moves focus to the room title (not body) and selects refused-copy link', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Denied'));

    const privateRoom = { ...fixturePublicRoom, visibility: 'private' as const };
    stub.setRoute('GET', '/api/rooms', { status: 200, body: fixtureLobby });
    stub.setRoute('POST', '/api/rooms', { status: 201, body: { ok: true, room: privateRoom } });
    stub.setRoute('POST', '/api/rooms/room-1/join', {
      status: 200,
      body: { ...fixtureJoinResponse, room: privateRoom },
    });
    let invites: { id: string; code: string; expiresAt: string }[] = [];
    stub.setRoute('GET', '/api/rooms/room-1/access', () => ({
      status: 200,
      body: { ok: true, invites, moderators: [], banned: [] },
    }));
    stub.setRoute('POST', '/api/rooms/room-1/invites', () => {
      const created = { id: 'inv-sel', code: 'selcode1', expiresAt: '2027-01-01T00:00:00.000Z' };
      invites = [created];
      return { status: 201, body: { ok: true, invite: created } };
    });

    renderAt('/rooms');
    await user.type(await screen.findByLabelText(/Room title/i), 'Private Focus Room');
    await user.click(screen.getByLabelText(/^Private/i));
    await user.click(screen.getByRole('button', { name: /Create room and enter/i }));
    await answerJoin(fakeSocket, {
      participants: [{ ...fixtureSelfLiveParticipant, role: 'host' }],
    });

    const dialog = await screen.findByRole('dialog', { name: /Invite people/i });
    await user.click(within(dialog).getByRole('button', { name: /Create invite link/i }));

    const newInput = (await within(dialog).findByDisplayValue(/selcode1/)) as HTMLInputElement;
    await waitFor(() => {
      expect(newInput).toHaveFocus();
      expect(newInput.selectionStart).toBe(0);
      expect(newInput.selectionEnd).toBe(newInput.value.length);
    });

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Invite people/i })).not.toBeInTheDocument();
    });
    const heading = screen.getByRole('heading', { name: privateRoom.title });
    expect(heading).toHaveFocus();
  });

  it('losing staff role while Manage room is open moves focus to room title (not body)', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/rooms/room-1/access', {
      status: 200,
      body: { ok: true, invites: [], moderators: [], banned: [] },
    });
    stub.setRoute('GET', '/api/rooms/room-1/reports', {
      status: 200,
      body: { ok: true, reports: [] },
    });

    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'moderator' },
          { ...fixtureOtherLiveParticipant, role: 'host' },
        ],
      },
    });

    await user.click(screen.getByRole('button', { name: /^More$/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Manage room' }));
    expect(await screen.findByRole('dialog', { name: 'Manage room' })).toBeInTheDocument();

    await emit(fakeSocket, 'participant:updated', {
      roomId: 'room-1',
      participant: { ...fixtureSelfLiveParticipant, role: 'member' },
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Manage room' })).not.toBeInTheDocument();
    });
    const heading = screen.getByRole('heading', { name: fixturePublicRoom.title });
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
  });

  it('really leaves the room and clears cached access/reports so re-entering fetches fresh data without stale entries', async () => {
    const user = userEvent.setup();
    let banned = [
      { userId: 'u-old-ban', username: 'oldban', displayName: 'Old Banned', avatarUrl: null },
    ];
    stub.setRoute('GET', '/api/rooms/room-1/access', () => ({
      status: 200,
      body: { ok: true, invites: [], moderators: [], banned },
    }));
    stub.setRoute('GET', '/api/rooms/room-1/reports', {
      status: 200,
      body: { ok: true, reports: [] },
    });

    await enterRoom(user, fakeSocket, {
      snapshot: { participants: [{ ...fixtureSelfLiveParticipant, role: 'host' }] },
    });

    await user.click(screen.getByRole('button', { name: /^More$/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Manage room' }));
    const manage1 = await screen.findByRole('dialog', { name: 'Manage room' });
    expect(await within(manage1).findByText('Old Banned')).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Really leave the room
    banned = [];
    await user.click(screen.getByRole('button', { name: 'Leave room' }));
    await waitFor(() => {
      expect(window.location.pathname).not.toBe('/rooms/dsa-graph-sprint');
    });

    // Re-enter room and open Manage room -> stale "Old Banned" must NOT appear from cache
    const accessCallsBefore = stub.calls.filter(
      (c) => c.method === 'GET' && c.path === '/api/rooms/room-1/access',
    ).length;

    await enterRoom(user, fakeSocket, {
      snapshot: { participants: [{ ...fixtureSelfLiveParticipant, role: 'host' }] },
    });
    await user.click(screen.getByRole('button', { name: /^More$/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Manage room' }));
    const manage2 = await screen.findByRole('dialog', { name: 'Manage room' });
    expect(within(manage2).queryByText('Old Banned')).not.toBeInTheDocument();
    expect(await within(manage2).findByText('Nobody is banned.')).toBeInTheDocument();
    expect(
      stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/rooms/room-1/access').length,
    ).toBeGreaterThan(accessCallsBefore);
  });

  it('names the exact focus-back element (people list when target left) and aligns own-message reactions without ml-auto', async () => {
    const user = userEvent.setup();
    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'host' },
          { ...fixtureOtherLiveParticipant, role: 'member' },
        ],
        messages: [
          {
            id: 'msg-own-1',
            body: 'My own message',
            messageType: 'text',
            createdAt: '2026-12-20T10:01:00.000Z',
            senderUserId: fixtureUser.id,
            senderName: fixtureUser.displayName,
            senderAvatarUrl: fixtureUser.avatarUrl,
            reactions: [],
            questionId: null,
          },
        ],
      },
    });

    // Own message ContentMenu must NOT have ml-auto (keeps reactions next to bubble)
    const ownRow = document.querySelector<HTMLElement>('[data-message-id="msg-own-1"]')!;
    const ownMenuBtn = within(ownRow).getByRole('button', {
      name: `Actions for message from ${fixtureUser.displayName}`,
    });
    expect(ownMenuBtn.className).not.toContain('ml-auto');

    // Focus back names exact people list container when target leaves
    const trigger = screen.getByRole('button', {
      name: `Actions for ${fixtureOtherUser.displayName}`,
    });
    const peopleAside = trigger.closest('aside')!;
    const peopleList = peopleAside.querySelector<HTMLDivElement>('[tabindex="-1"]')!;

    await user.click(trigger);
    await user.click(await screen.findByRole('menuitem', { name: 'Ban' }));
    const dialog = await screen.findByRole('dialog', {
      name: `Ban ${fixtureOtherUser.displayName}?`,
    });

    await emit(fakeSocket, 'participant:left', {
      roomId: 'room-1',
      userId: fixtureOtherUser.id,
    });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(peopleList).toHaveFocus();
    });
  });
});
