import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();

vi.mock('socket.io-client', () => ({
  io: () => pool.io(),
}));

import type { NotificationType } from '@nexus/contracts';
import { setAccessToken } from '../../src/lib/http';
import {
  answerJoin,
  endTimer,
  installAppStub,
  renderAt,
  ROOM_PATH,
  runningTimer,
  sendTimer,
} from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { mockMedia } from '../helpers/media';
import { emitNotificationNew, makeNotification, waitForNotificationSocket } from '../helpers/notifications';

const ROOM = { id: 'room-1', slug: 'dsa-graph-sprint', title: 'DSA Graph Sprint' };
const GROUP = { id: 'group-1', name: 'Graph Crew', icon: 'book' as const, color: 'teal' as const };
const ACTOR = { userId: 'user-2', username: 'sam', displayName: 'Sam Rivera', avatarUrl: null };

function setVisibilityState(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
}

describe('Notification toasts and privacy (Spec 040)', () => {
  let stub: ReturnType<typeof installAppStub>;
  let media: ReturnType<typeof mockMedia>;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    window.sessionStorage.clear();
    setVisibilityState('visible');
    stub = installAppStub();
    stub.setRoute('GET', '/api/groups', {
      status: 200,
      body: { ok: true, groups: [], invitations: [] },
    });
    stub.setRoute('GET', '/api/groups/group-1', {
      status: 200,
      body: {
        ok: true,
        group: {
          id: 'group-1',
          name: 'Graph Crew',
          description: '',
          icon: 'book',
          color: 'teal',
          ownerId: 'user-1',
          myRole: 'member',
          memberCount: 2,
          activeRoom: null,
          createdAt: '2026-12-20T00:00:00.000Z',
        },
        members: [],
      },
    });
    stub.setRoute('GET', '/api/groups/group-1/last-session', {
      status: 200,
      body: { ok: true, lastSession: null },
    });
    stub.setRoute('GET', '/api/groups/group-1/week', {
      status: 200,
      body: { ok: true, week: { startsAt: '2026-12-21T00:00:00Z', endsAt: '2026-12-28T00:00:00Z', minutes: 0, goalMinutes: null, timeZone: 'UTC' } },
    });
    stub.setRoute('GET', '/api/groups/group-1/challenge', {
      status: 200, body: { ok: true, challenge: null, link: null },
    });
    stub.setRoute('GET', '/api/groups/group-1/streak', {
      status: 200,
      body: { ok: true, streak: { weeks: 0, thisWeek: false, timeZone: 'UTC' } },
    });
    media = mockMedia();
  });

  afterEach(() => {
    toast.dismiss();
    setVisibilityState('visible');
    media.restore();
    setAccessToken(null);
    stub.restore();
    vi.restoreAllMocks();
  });

  it('shows a 6s toast with Open for mention, answer_accepted, group_session_started, and group_invited, and Open navigates', async () => {
    const user = userEvent.setup();
    const customSpy = vi.spyOn(toast, 'custom');

    renderAt('/explore');
    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    const liveSocket = await waitForNotificationSocket(pool);

    const cases = [
      {
        notification: makeNotification({
          id: 't-mention',
          type: 'mention',
          actor: ACTOR,
          room: ROOM,
          group: null,
        }),
        text: 'Sam Rivera mentioned you in DSA Graph Sprint.',
      },
      {
        notification: makeNotification({
          id: 't-accepted',
          type: 'answer_accepted',
          actor: null,
          room: ROOM,
          group: null,
        }),
        text: 'Your answer was accepted in DSA Graph Sprint.',
      },
      {
        notification: makeNotification({
          id: 't-started',
          type: 'group_session_started',
          actor: ACTOR,
          room: ROOM,
          group: GROUP,
        }),
        text: 'Sam Rivera started studying in Graph Crew.',
      },
      {
        notification: makeNotification({
          id: 't-invited',
          type: 'group_invited',
          actor: ACTOR,
          room: null,
          group: GROUP,
        }),
        text: 'Sam Rivera invited you to Graph Crew.',
      },
    ];

    let unread = 0;
    for (const item of cases) {
      toast.dismiss();
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Open' })).not.toBeInTheDocument(),
      );
      unread += 1;
      await emitNotificationNew(liveSocket, item.notification, unread);
      const toastText = await screen.findByText(item.text);
      const toastCard = toastText.closest('div')!;
      expect(within(toastCard).getByRole('button', { name: 'Open' })).toBeInTheDocument();
      expect(customSpy).toHaveBeenLastCalledWith(
        expect.any(Function),
        expect.objectContaining({ duration: 6000 }),
      );
    }

    // Clicking Open navigates to the destination (/groups for the last toast: group_invited)
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(window.location.pathname).toBe('/groups'));
  });

  it('suppresses toast when on target page and tab is visible, shows when tab is hidden, and suppresses when panel is open', async () => {
    const user = userEvent.setup();
    renderAt('/rooms/dsa-graph-sprint');
    await screen.findByRole('button', { name: 'Notifications' });

    // On target page & visible -> no toast
    await emitNotificationNew(
      await waitForNotificationSocket(pool),
      makeNotification({ id: 'same-visible', type: 'mention', actor: ACTOR, room: ROOM }),
      1,
    );
    expect(
      screen.queryByText('Sam Rivera mentioned you in DSA Graph Sprint.'),
    ).not.toBeInTheDocument();

    // On target page & hidden tab -> toast shows
    setVisibilityState('hidden');
    await emitNotificationNew(
      pool.live,
      makeNotification({ id: 'same-hidden', type: 'mention', actor: ACTOR, room: ROOM }),
      2,
    );
    expect(
      await screen.findByText('Sam Rivera mentioned you in DSA Graph Sprint.'),
    ).toBeInTheDocument();
    toast.dismiss();
    setVisibilityState('visible');

    // Panel open -> no toast even on another page
    await user.click(screen.getByRole('button', { name: /Notifications/ }));
    await screen.findByRole('dialog', { name: 'Notifications' });
    const customSpy = vi.spyOn(toast, 'custom');
    await emitNotificationNew(
      pool.live,
      makeNotification({
        id: 'while-open',
        type: 'group_invited',
        actor: ACTOR,
        room: null,
        group: GROUP,
      }),
      3,
    );
    expect(customSpy).not.toHaveBeenCalled();
  });

  it('holds notification toasts in Focus Mode and flushes them after focus ends', async () => {
    const user = userEvent.setup();
    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room);
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await sendTimer(pool.room, runningTimer('focus'));

    await emitNotificationNew(
      await waitForNotificationSocket(pool),
      makeNotification({
        id: 'focus-held',
        type: 'group_invited',
        actor: ACTOR,
        room: null,
        group: GROUP,
      }),
      1,
    );
    expect(screen.queryByText('Sam Rivera invited you to Graph Crew.')).not.toBeInTheDocument();

    await endTimer(pool.room, 'focus');
    expect(
      await screen.findByText('Sam Rivera invited you to Graph Crew.'),
    ).toBeInTheDocument();
  });

  it('makes no toast for old notifications loaded on mount/reload or after reconnect', async () => {
    const customSpy = vi.spyOn(toast, 'custom');
    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: {
        ok: true,
        notifications: [
          makeNotification({ id: 'old-1', type: 'mention', isRead: false, actor: ACTOR, room: ROOM }),
        ],
        hasMore: false,
        unread: 1,
      },
    });

    renderAt('/explore');
    expect(await screen.findByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument();
    expect(customSpy).not.toHaveBeenCalled();

    // Reconnect reload also makes no toast
    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: {
        ok: true,
        notifications: [
          makeNotification({ id: 'old-2', type: 'group_invited', isRead: false, actor: ACTOR, room: null, group: GROUP }),
        ],
        hasMore: false,
        unread: 2,
      },
    });
    const liveSocket = await waitForNotificationSocket(pool);
    liveSocket.connected = false;
    liveSocket.trigger('disconnect', 'transport close');
    liveSocket.connect();
    expect(await screen.findByRole('button', { name: 'Notifications, 2 unread' })).toBeInTheDocument();
    expect(customSpy).not.toHaveBeenCalled();
  });

  it('privacy rule: question_answered leaves page HTML identical to a silent unknown type before opening panel', async () => {
    const titleBefore = document.title;

    // Run 1: silent unknown type (note_public_asked) with unread: 1
    renderAt('/explore');
    await screen.findByText('Explore the Network');
    await emitNotificationNew(
      await waitForNotificationSocket(pool),
      makeNotification({
        id: 'priv-unknown',
        type: 'future_unknown_type' as NotificationType,
        actor: ACTOR,
        room: ROOM,
      }),
      1,
    );
    await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    const htmlWithUnknown = document.body.innerHTML;
    cleanup();

    // Run 2: question_answered with unread: 1
    pool.reset();
    toast.dismiss();
    renderAt('/explore');
    await screen.findByText('Explore the Network');
    await emitNotificationNew(
      await waitForNotificationSocket(pool),
      makeNotification({
        id: 'priv-answered',
        type: 'question_answered',
        actor: ACTOR,
        room: ROOM,
      }),
      1,
    );
    await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    const htmlWithAnswered = document.body.innerHTML;

    const normalizeDynamic = (html: string) =>
      html
        .replace(/radix-[^"'\s]+/g, 'radix-id')
        .replace(/style="opacity:[^"]*"/g, 'style="opacity:1"');
    expect(normalizeDynamic(htmlWithAnswered)).toBe(normalizeDynamic(htmlWithUnknown));
    expect(htmlWithAnswered).not.toContain('answered your question');
    expect(document.title).toBe(titleBefore);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    cleanup();
  });
});
