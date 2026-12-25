import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { disconnectSocket } from '../../src/lib/socket';
import { setAccessToken } from '../../src/lib/http';
import { enterRoom, installAppStub, renderAt } from '../helpers/app';
import { fixtureOtherLiveParticipant, fixtureOtherUser, fixtureSelfLiveParticipant } from '../helpers/fixtures';
import { installGroupsApp } from '../helpers/groups-app';
import { GROUP_ID, sam } from '../helpers/groups';
import { fixtureFeedNote, makeSocialProfile, socialMaya, socialSam } from '../helpers/social';

const fakeSocket = await vi.hoisted(async () => {
  const { createFakeSocket } = await import('../helpers/fake-socket');
  return createFakeSocket();
});

vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

describe('Spec 046: a name leads to the page of that person', () => {
  let stub: ReturnType<typeof installAppStub> | null = null;

  beforeEach(() => {
    fakeSocket.reset();
    disconnectSocket();
  });

  afterEach(() => {
    setAccessToken(null);
    stub?.restore();
    stub = null;
    disconnectSocket();
    window.history.pushState(null, '', '/');
  });

  it('from the contributor and the pinner of a note; a deleted user is plain text', async () => {
    stub = installAppStub();
    stub.setRoute('GET', '/api/notes/public', {
      status: 200,
      body: {
        ok: true,
        notes: [
          fixtureFeedNote,
          {
            ...fixtureFeedNote,
            id: 'note-gone',
            contributor: { userId: null, displayName: 'Deleted user', avatarUrl: null },
          },
        ],
        nextCursor: null,
      },
    });
    renderAt('/notes?tab=public');

    expect(await screen.findByRole('link', { name: socialSam.displayName })).toHaveAttribute(
      'href',
      `/people/${socialSam.userId}`,
    );
    const pinners = screen.getAllByRole('link', { name: socialMaya.displayName });
    expect(pinners).toHaveLength(2);
    expect(pinners[0]).toHaveAttribute('href', `/people/${socialMaya.userId}`);
    expect(screen.queryByRole('link', { name: 'Deleted user' })).not.toBeInTheDocument();
    expect(screen.getByText(/Deleted user/)).toBeInTheDocument();
  });

  it('from a member of a group', async () => {
    const app = installGroupsApp();
    stub = app.api;
    renderAt(`/groups/${GROUP_ID}`);
    expect(await screen.findByRole('link', { name: sam.displayName })).toHaveAttribute(
      'href',
      `/people/${sam.userId}`,
    );
  });

  it('from the menu of a person in a room, and the stay goes on', async () => {
    const user = userEvent.setup();
    stub = installAppStub();
    stub.setRoute('GET', `/api/social/people/${fixtureOtherUser.id}`, {
      status: 200,
      body: makeSocialProfile(),
    });
    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'member' },
          { ...fixtureOtherLiveParticipant, role: 'member' },
        ],
      },
    });
    await user.click(
      screen.getByRole('button', { name: `Actions for ${fixtureOtherUser.displayName}` }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'View page' }));

    expect(
      await screen.findByRole('heading', { name: fixtureOtherUser.displayName }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(window.location.pathname).toBe(`/people/${fixtureOtherUser.id}`),
    );
    expect(stub.calls.some((c) => c.path === '/api/rooms/room-1/leave')).toBe(false);
    expect(fakeSocket.emitted.some((e) => e.event === 'room:leave')).toBe(false);
  });
});
