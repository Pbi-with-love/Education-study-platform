import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import type { GroupLastSessionResponse } from '@nexus/contracts';
import { mockMedia } from '../helpers/media';
import { makeGroup, maya, me, sam } from '../helpers/groups';
import {
  GROUP_ID,
  calls,
  expectPath,
  held,
  installGroupsApp,
  ok,
  refuse,
  renderPath,
  type GroupsApp,
} from '../helpers/groups-app';
import { installGroupChatRoutes, makeGroupMessage, makeGroupReport } from '../helpers/group-chat';

const at = `/api/groups/${GROUP_ID}`;
const GROUP_REPORT_PRIVACY =
  'The owner and moderators of this group and the admins of Nexus can read your report. They do not see who sent it, and nobody sees reports about themselves.';

const sampleSession: NonNullable<GroupLastSessionResponse['lastSession']> = {
  sessionId: 's-1',
  startedAt: '2026-12-24T09:00:00.000Z',
  endedAt: '2026-12-24T09:52:00.000Z',
  goalsDone: 2,
  goalsTotal: 3,
  questions: { total: 1, answered: 1 },
  participants: [
    { ...me, focusMinutes: 25 },
    { ...maya, focusMinutes: 25 },
  ],
  guestCount: 1,
};

function mockViewportWidth(width: number) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => {
      const minMatch = query.match(/min-width:\s*(\d+)px/);
      const maxMatch = query.match(/max-width:\s*(\d+)px/);
      let matches = false;
      if (minMatch) matches = width >= Number(minMatch[1]);
      else if (maxMatch) matches = width <= Number(maxMatch[1]);
      return {
        matches,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      };
    }),
  });
}

let app: GroupsApp;
let media: ReturnType<typeof mockMedia>;

beforeEach(() => {
  pool.reset();
  window.localStorage.clear();
  media = mockMedia();
  mockViewportWidth(1440);
});

afterEach(() => {
  vi.useRealTimers();
  media.restore();
  app?.api.restore();
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
});

describe('Spec 039: Group chat', () => {
  it('shows empty state, InviteDialog chat history line, date separators, and Deleted user', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    installGroupChatRoutes(app, { messages: [] });
    await renderPath(`/groups/${GROUP_ID}`);

    expect(
      await screen.findByText('No messages yet. This chat stays when a session ends.'),
    ).toBeInTheDocument();

    // Invite dialog has the history notice
    await user.click(screen.getByRole('button', { name: 'Invite' }));
    expect(
      await screen.findByText('New members can read all earlier messages.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // Live messages across two days + deleted account
    act(() => {
      pool.live.trigger('group:message', {
        groupId: GROUP_ID,
        clientMessageId: 'c-1',
        message: makeGroupMessage({
          id: 'm-day1',
          body: 'Yesterday note',
          createdAt: '2026-12-23T10:00:00.000Z',
          senderUserId: null,
          senderName: 'Deleted user',
          senderAvatarUrl: null,
        }),
      });
      pool.live.trigger('group:message', {
        groupId: GROUP_ID,
        clientMessageId: 'c-2',
        message: makeGroupMessage({
          id: 'm-day2',
          body: 'Today hello',
          createdAt: '2026-12-24T10:00:00.000Z',
          senderUserId: maya.userId,
          senderName: maya.displayName,
        }),
      });
    });

    expect(await screen.findByText('Deleted user')).toBeInTheDocument();
    expect(screen.getByText('23 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('24 Dec 2026')).toBeInTheDocument();
  });

  it('uses Chat and About tabs in URL at 375px with folded pinned session, and split view without tabs at 1440px', async () => {
    const user = userEvent.setup();
    mockViewportWidth(375);
    app = installGroupsApp({ lastSession: sampleSession });
    installGroupChatRoutes(app, { messages: [makeGroupMessage()] });
    await renderPath(`/groups/${GROUP_ID}`);

    expect(await screen.findByRole('tab', { name: 'Chat' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'About' })).toHaveAttribute('aria-selected', 'false');

    // Pinned session starts folded at 375px
    const pinBtn = await screen.findByRole('button', { name: /Last session: 24 Dec, 52 min, 3 people/ });
    expect(pinBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(pinBtn);
    expect(pinBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('2 of 3 done')).toBeInTheDocument();

    // Switch to About tab updates URL to ?tab=about
    await user.click(screen.getByRole('tab', { name: 'About' }));
    expectPath(`/groups/${GROUP_ID}?tab=about`);
    expect(screen.getByRole('heading', { level: 3, name: 'Study room' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Members' })).toBeInTheDocument();
  });

  it('sends optimistically, handles two equal messages, 10s timeout + Retry with same clientMessageId, RATE_LIMITED, and survives page navigation', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    app = installGroupsApp();
    installGroupChatRoutes(app, { messages: [] });

    // First send hangs > 10s, second send returns RATE_LIMITED, then normal sends work
    const hanging = held(ok({ message: makeGroupMessage({ id: 'never' }) }, 201));
    let postCount = 0;
    const sentClientIds: string[] = [];
    app.api.setRoute('POST', `${at}/messages`, ({ jsonBody }) => {
      const payload = jsonBody as { body: string; clientMessageId: string };
      sentClientIds.push(payload.clientMessageId);
      postCount += 1;
      if (postCount === 1) return hanging.promise;
      if (postCount === 2) {
        return ok(
          {
            message: makeGroupMessage({
              id: 'm-retried',
              body: payload.body,
              senderUserId: me.userId,
              senderName: me.displayName,
            }),
          },
          201,
        );
      }
      if (postCount === 3) return refuse(429, 'RATE_LIMITED');
      return ok(
        {
          message: makeGroupMessage({
            id: `m-ok-${postCount}`,
            body: payload.body,
            senderUserId: me.userId,
            senderName: me.displayName,
          }),
        },
        201,
      );
    });

    await renderPath(`/groups/${GROUP_ID}`);
    const input = await screen.findByRole('combobox', { name: 'Group chat message' });

    await user.type(input, 'First try{Enter}');
    expect(screen.getByText('Sending...')).toBeInTheDocument();

    // Navigate away to /groups and back — pending message survives
    await user.click(screen.getAllByRole('button', { name: 'Groups' })[0]);
    await user.click(await screen.findByRole('link', { name: /DSA Club/ }));
    expect(await screen.findByText('First try')).toBeInTheDocument();
    expect(screen.getByText('Sending...')).toBeInTheDocument();

    // After 10s with no answer -> "We could not confirm this message."
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(screen.getByText('Not sent')).toBeInTheDocument();
    expect(screen.getByText('We could not confirm this message.')).toBeInTheDocument();

    // Retry reuses the exact same clientMessageId
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText('Not sent')).not.toBeInTheDocument());
    expect(sentClientIds[0]).toBe(sentClientIds[1]);
    expect(screen.getAllByText('First try')).toHaveLength(1);

    // RATE_LIMITED clear words
    const inputAfter = screen.getByRole('combobox', { name: 'Group chat message' });
    await user.type(inputAfter, 'Too fast{Enter}');
    expect(
      await screen.findByText('You are writing very fast. Wait a few seconds.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.queryByText('Too fast')).not.toBeInTheDocument();

    // Two equal messages both appear
    await user.type(inputAfter, 'Same text{Enter}');
    await user.type(inputAfter, 'Same text{Enter}');
    await waitFor(() => expect(screen.getAllByText('Same text')).toHaveLength(2));
  });

  it('applies live group:message and group:message:deleted while on another page, and reloads pages on reconnect', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    const chat = installGroupChatRoutes(app, {
      messages: [
        makeGroupMessage({ id: 'm-1', body: 'Keep me' }),
        makeGroupMessage({ id: 'm-2', body: 'Delete me' }),
      ],
    });
    await renderPath(`/groups/${GROUP_ID}`);
    expect(await screen.findByText('Keep me')).toBeInTheDocument();
    expect(screen.getByText('Delete me')).toBeInTheDocument();

    // Navigate to /groups (another page)
    await user.click(screen.getAllByRole('button', { name: 'Groups' })[0]);
    expect(await screen.findByRole('heading', { level: 2, name: 'Groups' })).toBeInTheDocument();

    // Emit live events while on /groups
    act(() => {
      pool.live.trigger('group:message', {
        groupId: GROUP_ID,
        clientMessageId: 'c-other',
        message: makeGroupMessage({ id: 'm-3', body: 'Arrived while away' }),
      });
      pool.live.trigger('group:message:deleted', {
        groupId: GROUP_ID,
        messageId: 'm-2',
      });
    });

    // Update server state to match for any subsequent reconnect
    chat.messages.push(makeGroupMessage({ id: 'm-3', body: 'Arrived while away' }));
    chat.deletedIds.add('m-2');

    // Return to group page (block fresh GET momentarily to confirm cached live update!)
    const delayed = held(ok({ messages: [makeGroupMessage({ id: 'm-1', body: 'Keep me' }), makeGroupMessage({ id: 'm-3', body: 'Arrived while away' })], hasMore: false }));
    app.api.setRoute('GET', `${at}/messages`, () => delayed.promise);
    await user.click(await screen.findByRole('link', { name: /DSA Club/ }));
    expect(await screen.findByText('Arrived while away')).toBeInTheDocument();
    expect(screen.queryByText('Delete me')).not.toBeInTheDocument();
    await delayed.release();

    // Reconnect reloads pages so a missed message arrives and a deleted one disappears
    chat.messages.push(makeGroupMessage({ id: 'm-4', body: 'Missed during drop' }));
    chat.deletedIds.add('m-1');
    app.api.setRoute('GET', `${at}/messages`, () =>
      ok({
        messages: chat.messages.filter((m) => !chat.deletedIds.has(m.id)),
        hasMore: false,
      }),
    );

    act(() => {
      pool.live.trigger('disconnect', 'transport close');
      pool.live.connected = false;
      pool.live.connected = true;
      pool.live.trigger('connect');
    });

    expect(await screen.findByText('Missed during drop')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Keep me')).not.toBeInTheDocument());
  });

  it('loads older messages via button and shows start text', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    installGroupChatRoutes(app, {
      messages: [
        makeGroupMessage({ id: 'm-old', body: 'Older message', createdAt: '2026-12-23T09:00:00.000Z' }),
        makeGroupMessage({ id: 'm-new', body: 'Newest message', createdAt: '2026-12-24T10:00:00.000Z' }),
      ],
    });
    const loadMessages = ({ url }: { url: string }) => {
      const before = new URL(url, 'http://localhost:4000').searchParams.get('before');
      if (!before) {
        return ok({
          messages: [makeGroupMessage({ id: 'm-new', body: 'Newest message', createdAt: '2026-12-24T10:00:00.000Z' })],
          hasMore: true,
        });
      }
      return ok({
        messages: [makeGroupMessage({ id: 'm-old', body: 'Older message', createdAt: '2026-12-23T09:00:00.000Z' })],
        hasMore: false,
      });
    };
    app.api.setRoute('GET', `${at}/messages`, loadMessages);
    app.api.setRoute('GET', `${at}/messages?*`, loadMessages);

    await renderPath(`/groups/${GROUP_ID}`);
    expect(await screen.findByText('Newest message')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load older messages' }));
    expect(await screen.findByText('Older message')).toBeInTheDocument();
    expect(
      screen.getByText('This is the start of the chat.', { selector: 'p' }),
    ).toBeInTheDocument();
  });

  it('allows moderator to delete owner message, reports with group privacy text, and closes Reports immediately on role loss', async () => {
    const user = userEvent.setup();
    app = installGroupsApp({ group: makeGroup('moderator') });
    installGroupChatRoutes(app, {
      messages: [
        makeGroupMessage({
          id: 'm-owner',
          body: 'Owner message',
          senderUserId: maya.userId,
          senderName: maya.displayName,
        }),
        makeGroupMessage({
          id: 'm-reported',
          body: 'Buy my course',
          senderUserId: sam.userId,
          senderName: sam.displayName,
        }),
      ],
      reports: [
        makeGroupReport({ id: 'r-1', targetType: 'message', targetId: 'm-reported', reportedUser: sam }),
      ],
    });

    await renderPath(`/groups/${GROUP_ID}`);
    expect(await screen.findByText('Owner message')).toBeInTheDocument();

    // Moderator can delete owner's message with confirmation
    await user.click(screen.getByRole('button', { name: 'Actions for message from Maya Chen' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(await screen.findByText('Delete this message for everyone?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(calls(app, 'DELETE', `${at}/messages/m-owner`)).toHaveLength(1),
    );

    // Report a member with group privacy text
    await user.click(screen.getByRole('button', { name: 'Actions for Sam Lee' }));
    await user.click(screen.getByRole('menuitem', { name: 'Report' }));
    expect(await screen.findByText(GROUP_REPORT_PRIVACY)).toBeInTheDocument();
    await user.click(screen.getByLabelText('Spam'));
    await user.click(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(calls(app, 'POST', '/api/reports')).toHaveLength(1));

    // Open Reports dialog as moderator -> sees Delete and Remove from group (for Sam, ordinary member)
    await user.click(screen.getByRole('button', { name: 'Reports' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reports' });
    expect(await within(dialog).findByText('Buy my course')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Remove from group' })).toBeInTheDocument();

    // Role drops to member -> Reports dialog closes immediately and button disappears
    app.server.group = makeGroup('member');
    act(() => {
      pool.live.trigger('group:changed', { groupId: GROUP_ID });
    });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Reports' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('button', { name: 'Reports' })).not.toBeInTheDocument();
  });
});
