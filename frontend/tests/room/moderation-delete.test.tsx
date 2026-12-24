import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { disconnectSocket } from '../../src/lib/socket';
import { emit, enterRoom, installAppStub, makeQuestion, sent } from '../helpers/app';
import {
  fixtureOtherLiveParticipant,
  fixtureOtherUser,
  fixtureSelfLiveParticipant,
  fixtureUser,
} from '../helpers/fixtures';

describe('Spec 029 piece 9: delete messages and questions', () => {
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

  it('author deletes own message; staff deletes others; event before ack closes dialog; offline shows error in dialog', async () => {
    const user = userEvent.setup();
    const myMsg = {
      id: 'm-mine',
      body: 'My own message',
      messageType: 'text' as const,
      createdAt: '2026-12-20T10:00:00.000Z',
      senderUserId: fixtureUser.id,
      senderName: fixtureUser.displayName,
      senderAvatarUrl: fixtureUser.avatarUrl,
      reactions: [],
      questionId: null,
    };
    const otherMsg = {
      id: 'm-other',
      body: 'Maya message',
      messageType: 'text' as const,
      createdAt: '2026-12-20T10:01:00.000Z',
      senderUserId: fixtureOtherUser.id,
      senderName: fixtureOtherUser.displayName,
      senderAvatarUrl: fixtureOtherUser.avatarUrl,
      reactions: [],
      questionId: null,
    };

    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'host' },
          { ...fixtureOtherLiveParticipant, role: 'member' },
        ],
        messages: [myMsg, otherMsg],
      },
    });

    // Own message has Delete and no Report
    await user.click(
      screen.getByRole('button', { name: `Actions for message from ${fixtureUser.displayName}` }),
    );
    expect(await screen.findByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Report' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Delete this message for everyone?',
    });
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(sent(fakeSocket, 'message:delete')).toEqual([
      { roomId: 'room-1', messageId: 'm-mine' },
    ]);

    // Event arrives BEFORE ack -> closes dialog and removes message
    await emit(fakeSocket, 'message:deleted', { roomId: 'room-1', messageId: 'm-mine' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByText('My own message')).not.toBeInTheDocument();
    });

    // Late error ack is ignored
    await act(async () => {
      fakeSocket.answerLastAck('message:delete', {
        ok: false,
        code: 'MESSAGE_NOT_FOUND',
        message: 'Not found',
      });
    });

    // Open delete for otherMsg, go offline -> shows offline error in dialog, no toast
    const otherRow = document.querySelector<HTMLElement>('[data-message-id="m-other"]')!;
    await user.click(
      within(otherRow).getByRole('button', {
        name: `Actions for message from ${fixtureOtherUser.displayName}`,
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const otherDialog = await screen.findByRole('dialog', {
      name: 'Delete this message for everyone?',
    });

    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });

    await user.click(within(otherDialog).getByRole('button', { name: 'Delete' }));
    expect(await within(otherDialog).findByRole('alert')).toHaveTextContent(
      'You are offline. Try again when you are back in the room.',
    );
  });

  it('deletes a question with exact confirmation text and anonymous label', async () => {
    const user = userEvent.setup();
    const anonQ = makeQuestion('q-anon', {
      body: 'Anonymous question body',
      isAnonymous: true,
      author: null,
    });

    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [{ ...fixtureSelfLiveParticipant, role: 'member' }],
        questions: [anonQ],
        myQuestions: { askedIds: ['q-anon'], votedIds: [] },
      },
    });

    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    await user.click(screen.getByRole('button', { name: 'Actions for anonymous question' }));
    expect(await screen.findByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Report' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Delete this question for everyone?',
    });
    expect(
      within(dialog).getByText('Its votes go too. Its answers stay in the chat.'),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(sent(fakeSocket, 'question:delete')).toEqual([
      { roomId: 'room-1', questionId: 'q-anon' },
    ]);

    await act(async () => {
      fakeSocket.answerLastAck('question:delete', { ok: true });
    });
    await emit(fakeSocket, 'question:deleted', { roomId: 'room-1', questionId: 'q-anon' });
    await waitFor(() => {
      expect(screen.queryByText('Anonymous question body')).not.toBeInTheDocument();
    });
  });
});
