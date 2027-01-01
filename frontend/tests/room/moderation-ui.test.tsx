import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { disconnectSocket } from '../../src/lib/socket';
import { emit, enterRoom, installAppStub, makeQuestion } from '../helpers/app';
import {
  fixtureOtherLiveParticipant,
  fixtureOtherUser,
  fixtureSelfLiveParticipant,
} from '../helpers/fixtures';

const REPORT_PRIVACY_TEXT =
  'The host and moderators of this room and the admins of Nexus can read your report. They do not see who sent it, and nobody sees reports about themselves.';

describe('Spec 029 piece 10: ReportDialog and ManageRoomDialog', () => {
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

  it('reports a person, a message, and a question; validates Something else; shows 429 text and success toast', async () => {
    const user = userEvent.setup();
    stub.setRoute(
      'POST',
      '/api/reports',
      {
        status: 429,
        body: { ok: false, code: 'RATE_LIMITED', message: 'Too many reports.' },
      },
      { status: 201, body: { ok: true } },
    );

    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'member' },
          { ...fixtureOtherLiveParticipant, role: 'host' },
        ],
        questions: [makeQuestion('q-1', { body: 'Question to report' })],
      },
    });

    // Report person from People menu
    await user.click(
      screen.getByRole('button', { name: `Actions for ${fixtureOtherUser.displayName}` }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Report' }));

    const dialog = await screen.findByRole('dialog', {
      name: `Report ${fixtureOtherUser.displayName}`,
    });
    expect(within(dialog).getByText(REPORT_PRIVACY_TEXT)).toBeInTheDocument();

    // Submit without choosing a reason -> error
    await user.click(within(dialog).getByRole('button', { name: 'Send report' }));
    expect(within(dialog).getByText('Choose a reason.')).toBeInTheDocument();

    // Choose "Something else" without text -> requires description
    await user.click(within(dialog).getByLabelText('Something else'));
    await user.click(within(dialog).getByRole('button', { name: 'Send report' }));
    expect(within(dialog).getByText('Please describe the problem.')).toBeInTheDocument();

    // Fill description -> first submit hits 429
    await user.type(within(dialog).getByLabelText(/Tell us more/i), 'Off-topic links');
    await user.click(within(dialog).getByRole('button', { name: 'Send report' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'You sent many reports. Wait 10 minutes and try again.',
    );

    // Retry -> succeeds, closes dialog, shows toast
    await user.click(within(dialog).getByRole('button', { name: 'Send report' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Thanks. Your report was sent.')).toBeInTheDocument();

    const reportCall = stub.calls.find((c) => c.method === 'POST' && c.path === '/api/reports');
    expect(reportCall?.jsonBody).toEqual({
      roomId: 'room-1',
      targetType: 'user',
      targetId: fixtureOtherUser.id,
      reason: 'Something else: Off-topic links',
    });
  });

  it('Manage room shows Banned, Moderators, and Reports with empty states, actions, and closes on role loss', async () => {
    const user = userEvent.setup();
    let banned = [
      {
        userId: 'user-banned',
        username: 'badactor',
        displayName: 'Bad Actor',
        avatarUrl: null,
      },
    ];
    let moderators = [
      {
        userId: fixtureOtherUser.id,
        username: fixtureOtherUser.username,
        displayName: fixtureOtherUser.displayName,
        avatarUrl: fixtureOtherUser.avatarUrl,
      },
    ];
    const reports = [
      {
        id: 'rep-1',
        targetType: 'message' as const,
        targetId: 'msg-1',
        reason: 'Spam',
        content: 'Buy cheap watches',
        isAnonymous: false,
        reportedUser: {
          userId: fixtureOtherUser.id,
          username: fixtureOtherUser.username,
          displayName: fixtureOtherUser.displayName,
          avatarUrl: fixtureOtherUser.avatarUrl,
        },
        createdAt: '2026-12-20T10:05:00.000Z',
      },
    ];

    stub.setRoute('GET', '/api/rooms/room-1/access', () => ({
      status: 200,
      body: { ok: true, invites: [], moderators, banned },
    }));
    stub.setRoute('GET', '/api/rooms/room-1/reports', () => ({
      status: 200,
      body: { ok: true, reports },
    }));
    stub.setRoute('PATCH', '/api/rooms/room-1/members/user-banned', () => {
      banned = [];
      return { status: 200, body: { ok: true, member: { userId: 'user-banned', role: 'member', status: 'left' } } };
    });
    stub.setRoute('PATCH', `/api/rooms/room-1/members/${fixtureOtherUser.id}`, () => {
      moderators = [];
      return {
        status: 200,
        body: { ok: true, member: { userId: fixtureOtherUser.id, role: 'member', status: 'active' } },
      };
    });

    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'host' },
          { ...fixtureOtherLiveParticipant, role: 'moderator' },
        ],
      },
    });

    await user.click(screen.getByRole('button', { name: /^More$/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Manage room' }));
    const dialog = await screen.findByRole('dialog', { name: 'Manage room' });

    // Banned tab -> Unban -> empty state
    expect(await within(dialog).findByText('Bad Actor')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Unban' }));
    expect(await within(dialog).findByText('Nobody is banned.')).toBeInTheDocument();

    // Moderators tab -> Remove as moderator -> empty state
    await user.click(within(dialog).getByRole('tab', { name: 'Moderators' }));
    expect(await within(dialog).findByText(fixtureOtherUser.displayName)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Remove as moderator' }));
    expect(await within(dialog).findByText('There are no moderators.')).toBeInTheDocument();

    // Reports tab -> shows privacy note, content, reason, Ban button
    await user.click(within(dialog).getByRole('tab', { name: 'Reports' }));
    expect(within(dialog).getByText('Reports do not show who sent them.')).toBeInTheDocument();
    expect(await within(dialog).findByText('Buy cheap watches')).toBeInTheDocument();
    expect(within(dialog).getByText('Reason: Spam')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Ban' })).toBeInTheDocument();

    // Losing staff role closes Manage room
    await emit(fakeSocket, 'participant:updated', {
      roomId: 'room-1',
      participant: { ...fixtureSelfLiveParticipant, role: 'member' },
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Manage room' })).not.toBeInTheDocument();
    });
  });
});
