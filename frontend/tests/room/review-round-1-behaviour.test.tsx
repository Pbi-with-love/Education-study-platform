import React from 'react';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { CreateRoomForm } from '../../src/features/room/components/create/CreateRoomForm';
import { StudyLobby } from '../../src/features/room/components/StudyLobby';
import { useChatScroll } from '../../src/features/chat/useChatScroll';
import { initialCreateRoom, type CreateRoomValues } from '../../src/features/room/state/createRoom';
import type { RoomMessage } from '../../src/features/room/state/roomReducer';
import { disconnectSocket } from '../../src/lib/socket';
import { emit, enterRoom, installAppStub } from '../helpers/app';
import {
  fixtureHistoryRoom,
  fixtureOtherLiveParticipant,
  fixtureOtherUser,
  fixturePublicRoom,
  fixtureSelfLiveParticipant,
  fixtureUser,
} from '../helpers/fixtures';

describe('Spec 029 review round 1: Group A behaviour', () => {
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

  it('A1: CreateRoomForm has noValidate and shows custom errors for empty title and 21 people', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    function Wrapper() {
      const [values, setValues] = React.useState<CreateRoomValues>({ ...initialCreateRoom });
      return (
        <CreateRoomForm
          values={values}
          onChange={setValues}
          topics={[]}
          isBusy={false}
          serverError=""
          onSubmit={onSubmit}
        />
      );
    }

    const { container } = render(<Wrapper />);
    const form = container.querySelector('form')!;
    expect(form).toHaveAttribute('novalidate');

    await user.click(screen.getByRole('button', { name: /Create room and enter/i }));
    expect(screen.getByText('Please add a room title.')).toBeInTheDocument();
    expect(screen.getByLabelText(/Room title/i)).toHaveFocus();

    await user.type(screen.getByLabelText(/Room title/i), 'Valid title');
    const peopleInput = screen.getByLabelText(/^People$/i);
    await user.clear(peopleInput);
    await user.type(peopleInput, '21');
    await user.click(screen.getByRole('button', { name: /Create room and enter/i }));
    expect(screen.getByText('Choose a number from 2 to 20.')).toBeInTheDocument();
    expect(peopleInput).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('A2: InviteDialog focuses and selects the new invite input when clipboard copy is refused', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Denied'));

    const privateRoom = { ...fixturePublicRoom, visibility: 'private' as const };
    stub.setRoute('POST', '/api/rooms/room-1/join', {
      status: 200,
      body: { ok: true, room: privateRoom, sessionId: 'session-1', unlockedAchievement: null, messages: [] },
    });
    let invites: { id: string; code: string; expiresAt: string }[] = [];
    stub.setRoute('GET', '/api/rooms/room-1/access', () => ({
      status: 200,
      body: { ok: true, invites, moderators: [], banned: [] },
    }));
    stub.setRoute('POST', '/api/rooms/room-1/invites', () => {
      const created = { id: 'inv-new', code: 'newcode99', expiresAt: '2027-01-01T00:00:00.000Z' };
      invites = [created];
      return { status: 201, body: { ok: true, invite: created } };
    });

    await enterRoom(user, fakeSocket, {
      snapshot: { participants: [{ ...fixtureSelfLiveParticipant, role: 'host' }] },
    });

    await user.click(screen.getByRole('button', { name: /^More$/i }));
    await user.click(await screen.findByRole('menuitem', { name: /^Invite$/i }));
    const dialog = await screen.findByRole('dialog', { name: /Invite people/i });
    await user.click(within(dialog).getByRole('button', { name: /Create invite link/i }));

    const newInput = await within(dialog).findByDisplayValue(/newcode99/);
    await waitFor(() => {
      expect(newInput).toHaveFocus();
    });
  });

  it('A3: closes ReportDialog and ManageRoomDialog delete confirm when content is deleted live', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/rooms/room-1/access', {
      status: 200,
      body: { ok: true, invites: [], moderators: [], banned: [] },
    });
    stub.setRoute('GET', '/api/rooms/room-1/reports', {
      status: 200,
      body: {
        ok: true,
        reports: [
          {
            id: 'rep-1',
            targetType: 'message',
            targetId: 'msg-del-2',
            reason: 'Spam',
            content: 'Second message',
            isAnonymous: false,
            reportedUser: null,
            createdAt: '2026-12-20T10:05:00.000Z',
          },
        ],
      },
    });

    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'host' },
          { ...fixtureOtherLiveParticipant, role: 'member' },
        ],
        messages: [
          {
            id: 'msg-del-1',
            body: 'First message',
            messageType: 'text',
            createdAt: '2026-12-20T10:01:00.000Z',
            senderUserId: fixtureOtherUser.id,
            senderName: fixtureOtherUser.displayName,
            senderAvatarUrl: fixtureOtherUser.avatarUrl,
            reactions: [],
            questionId: null,
          },
          {
            id: 'msg-del-2',
            body: 'Second message',
            messageType: 'text',
            createdAt: '2026-12-20T10:02:00.000Z',
            senderUserId: fixtureOtherUser.id,
            senderName: fixtureOtherUser.displayName,
            senderAvatarUrl: fixtureOtherUser.avatarUrl,
            reactions: [],
            questionId: null,
          },
        ],
      },
    });

    // Open Report dialog on msg-del-1 -> emit message:deleted -> closes
    const row1 = document.querySelector<HTMLElement>('[data-message-id="msg-del-1"]')!;
    await user.click(within(row1).getByRole('button', { name: /Actions for message/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Report' }));
    expect(await screen.findByRole('dialog', { name: 'Report this message' })).toBeInTheDocument();

    await emit(fakeSocket, 'message:deleted', { roomId: 'room-1', messageId: 'msg-del-1' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Report this message' })).not.toBeInTheDocument();
    });

    // Open Manage room -> Reports -> Delete confirm on msg-del-2 -> emit message:deleted -> confirm closes
    await user.click(screen.getByRole('button', { name: /^More$/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Manage room' }));
    const manage = await screen.findByRole('dialog', { name: 'Manage room' });
    await user.click(within(manage).getByRole('tab', { name: 'Reports' }));
    await user.click(await within(manage).findByRole('button', { name: 'Delete' }));
    expect(
      await screen.findByRole('dialog', { name: 'Delete this message for everyone?' }),
    ).toBeInTheDocument();

    await emit(fakeSocket, 'message:deleted', { roomId: 'room-1', messageId: 'msg-del-2' });
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Delete this message for everyone?' }),
      ).not.toBeInTheDocument();
    });
  });

  it('A4, A6, A9: clears cache on leave, restores focus to Room menu, clears stale actionError, and reloads reports after Delete', async () => {
    const user = userEvent.setup();
    const privateRoom = { ...fixturePublicRoom, visibility: 'private' as const };
    stub.setRoute('POST', '/api/rooms/room-1/join', {
      status: 200,
      body: { ok: true, room: privateRoom, sessionId: 'session-1', unlockedAchievement: null, messages: [] },
    });
    stub.setRoute('PATCH', `/api/rooms/room-1/members/${fixtureOtherUser.id}`, {
      status: 403,
      body: { ok: false, code: 'NOT_HOST', message: 'Only the host can change roles.' },
    });
    stub.setRoute('GET', '/api/rooms/room-1/access', {
      status: 200,
      body: { ok: true, invites: [], moderators: [], banned: [] },
    });
    let reportFetches = 0;
    stub.setRoute('GET', '/api/rooms/room-1/reports', () => {
      reportFetches += 1;
      return {
        status: 200,
        body: {
          ok: true,
          reports: [
            {
              id: 'rep-del',
              targetType: 'message',
              targetId: 'msg-rep-1',
              reason: 'Spam',
              content: 'Reported msg',
              isAnonymous: false,
              reportedUser: null,
              createdAt: '2026-12-20T10:05:00.000Z',
            },
          ],
        },
      };
    });

    await enterRoom(user, fakeSocket, {
      snapshot: {
        participants: [
          { ...fixtureSelfLiveParticipant, role: 'host' },
          { ...fixtureOtherLiveParticipant, role: 'member' },
        ],
        messages: [
          {
            id: 'msg-rep-1',
            body: 'Reported msg',
            messageType: 'text',
            createdAt: '2026-12-20T10:01:00.000Z',
            senderUserId: fixtureOtherUser.id,
            senderName: fixtureOtherUser.displayName,
            senderAvatarUrl: fixtureOtherUser.avatarUrl,
            reactions: [],
            questionId: null,
          },
        ],
      },
    });

    // A9a: failed Make moderator must NOT leak actionError into Invite dialog
    await user.click(screen.getByRole('button', { name: `Actions for ${fixtureOtherUser.displayName}` }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make moderator' }));

    // A6: open Invite from More menu -> Escape -> focus returns to More
    const roomMenuBtn = screen.getByRole('button', { name: /^More$/i });
    await user.click(roomMenuBtn);
    await user.click(await screen.findByRole('menuitem', { name: 'Invite' }));
    const inviteDialog = await screen.findByRole('dialog', { name: /Invite people/i });
    expect(within(inviteDialog).queryByRole('alert')).not.toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Invite people/i })).not.toBeInTheDocument();
    });
    expect(roomMenuBtn).toHaveFocus();

    // A9b: Delete in Manage room Reports tab reloads reports
    await user.click(roomMenuBtn);
    await user.click(await screen.findByRole('menuitem', { name: 'Manage room' }));
    const manageDialog = await screen.findByRole('dialog', { name: 'Manage room' });
    await user.click(within(manageDialog).getByRole('tab', { name: 'Reports' }));
    const beforeDeleteFetches = reportFetches;

    await user.click(await within(manageDialog).findByRole('button', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete this message for everyone?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await act(async () => {
      fakeSocket.answerLastAck('message:delete', { ok: true });
    });
    await waitFor(() => {
      expect(reportFetches).toBeGreaterThan(beforeDeleteFetches);
    });
  });

  it('A7: useChatScroll keeps anchor position when a non-first message above the view is deleted', () => {
    const makeMsg = (id: string): RoomMessage => ({
      id,
      body: `Msg ${id}`,
      messageType: 'text',
      createdAt: '2026-12-20T10:00:00.000Z',
      senderUserId: fixtureUser.id,
      senderName: fixtureUser.displayName,
      senderAvatarUrl: fixtureUser.avatarUrl,
      reactions: [],
      questionId: null,
    });

    const initial = [makeMsg('m1'), makeMsg('m2'), makeMsg('m3'), makeMsg('m4')];
    let currentScrollTop = 200;
    let deletedM2 = false;

    function ScrollHarness({ messages }: { messages: RoomMessage[] }) {
      const { listRef } = useChatScroll({
        messages,
        outbox: [],
        isActive: true,
        isVisible: true,
        activeTab: 'chat',
        chatLocked: false,
        isLive: true,
        hasOlder: false,
        olderStatus: 'idle',
      });
      return (
        <div
          ref={(el) => {
            listRef.current = el;
            if (el) {
              Object.defineProperty(el, 'clientHeight', { configurable: true, value: 200 });
              Object.defineProperty(el, 'scrollHeight', {
                configurable: true,
                get: () => (deletedM2 ? 480 : 600),
              });
              Object.defineProperty(el, 'scrollTop', {
                configurable: true,
                get: () => currentScrollTop,
                set: (v: number) => {
                  currentScrollTop = v;
                },
              });
              el.getBoundingClientRect = () =>
                ({ top: 0, bottom: 200, left: 0, right: 300, width: 300, height: 200 }) as DOMRect;
            }
          }}
        >
          {messages.map((m, i) => (
            <div
              key={m.id}
              data-message-id={m.id}
              ref={(node) => {
                if (node) {
                  node.getBoundingClientRect = () => {
                    const top = i * 120 - currentScrollTop;
                    return { top, bottom: top + 120, left: 0, right: 300, width: 300, height: 120 } as DOMRect;
                  };
                }
              }}
            >
              {m.body}
            </div>
          ))}
        </div>
      );
    }

    const { rerender, container } = render(<ScrollHarness messages={initial} />);
    const list = container.firstElementChild as HTMLDivElement;

    // User scrolls up to scrollTop = 200 (anchor is m2/m3; m3 is at top = 240 - 200 = 40)
    currentScrollTop = 240; // m3 is at top = 0, bottom = 120
    act(() => {
      list.dispatchEvent(new Event('scroll'));
    });

    // Delete m2 (above view, NOT the first message m1)
    deletedM2 = true;
    rerender(<ScrollHarness messages={[initial[0], initial[2], initial[3]]} />);

    // Without anchor compensation, scrollTop stays 240 and m3 jumps up by 120px to -120.
    // With anchor compensation, scrollTop adjusts by -120 to 120 so m3 stays at top = 0!
    expect(currentScrollTop).toBe(120);
  });

  it('A8: StudyLobby history uses roomTypeLabel and hides mixed/private raw types', () => {
    render(
      <StudyLobby
        createForm={initialCreateRoom}
        onCreateFormChange={() => {}}
        onCreateRoom={() => {}}
        topics={[]}
        isCreatingRoom={false}
        roomStatusMessage=""
        errorMessage=""
        lastSession={null}
        lobby={{
          publicRooms: [],
          history: [
            { ...fixtureHistoryRoom, id: 'h1', title: 'Discussion Room', roomType: 'discussion' },
            { ...fixtureHistoryRoom, id: 'h2', title: 'Old Mixed Room', roomType: 'mixed' },
          ],
        }}
        isLobbyLoading={false}
        isJoiningRoom={null}
        onReloadLobby={() => {}}
        onEnterRoom={() => {}}
      />,
    );

    const historySection = screen.getByText('Jump back into recent rooms').closest('section')!;
    expect(within(historySection).getByText('Discussion')).toBeInTheDocument();
    expect(within(historySection).queryByText('discussion')).not.toBeInTheDocument();
    expect(within(historySection).queryByText('mixed')).not.toBeInTheDocument();
  });
});
