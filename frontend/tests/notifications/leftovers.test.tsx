import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();

vi.mock('socket.io-client', () => ({
  io: () => pool.io(),
}));

import { describeNotification } from '../../src/features/notifications/texts';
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
import { fixtureOtherUser } from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';
import {
  emitNotificationNew,
  emitNotificationRead,
  makeNotification,
  waitForNotificationSocket,
} from '../helpers/notifications';

const ROOM = { id: 'room-1', slug: 'dsa-graph-sprint', title: 'DSA Graph Sprint' };
const GROUP = { id: 'group-1', name: 'Graph Crew', icon: 'book' as const, color: 'teal' as const };
const ACTOR = { userId: 'user-2', username: 'sam', displayName: 'Sam Rivera', avatarUrl: null };

describe('Spec 040 leftovers: texts, races, chunking, toasts, and user switch', () => {
  let stub: ReturnType<typeof installAppStub>;
  let media: ReturnType<typeof mockMedia>;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    window.sessionStorage.clear();
    stub = installAppStub();
    stub.setRoute('POST', '/api/auth/logout', {
      status: 200,
      body: { ok: true, message: 'Logged out.' },
    });
    stub.setRoute('POST', '/api/auth/login', {
      status: 200,
      body: { ok: true, accessToken: 'tok-user-2', user: fixtureOtherUser },
    });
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
          members: [],
          createdAt: '2026-12-20T00:00:00.000Z',
        },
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
    media.restore();
    setAccessToken(null);
    stub.restore();
    vi.restoreAllMocks();
  });

  it('texts: question_answered and answer_accepted with only a group have no link and say place you can no longer open', () => {
    const qaGroupOnly = describeNotification(
      makeNotification({ type: 'question_answered', actor: ACTOR, room: null, group: GROUP }),
    );
    expect(qaGroupOnly).toEqual({
      text: 'Sam Rivera answered your question in a place you can no longer open.',
      href: null,
      icon: 'question_answered',
      toast: false,
    });

    const aaGroupOnly = describeNotification(
      makeNotification({ type: 'answer_accepted', actor: ACTOR, room: null, group: GROUP }),
    );
    expect(aaGroupOnly).toEqual({
      text: 'Your answer was accepted in a place you can no longer open.',
      href: null,
      icon: 'answer_accepted',
      toast: true,
    });
  });

  it('bell rows & links for question_answered, answer_accepted, group_session_started; live entry goes on top; reconnect updates list; notification:read > 0', async () => {
    const user = userEvent.setup();
    const qa = makeNotification({
      id: 'row-qa',
      type: 'question_answered',
      isRead: true,
      actor: ACTOR,
      room: ROOM,
    });
    const aa = makeNotification({
      id: 'row-aa',
      type: 'answer_accepted',
      isRead: true,
      actor: null,
      room: ROOM,
    });
    const gs = makeNotification({
      id: 'row-gs',
      type: 'group_session_started',
      isRead: true,
      actor: ACTOR,
      room: ROOM,
      group: GROUP,
    });

    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [qa, aa, gs], hasMore: false, unread: 3 },
    });

    renderAt('/explore');
    expect(await screen.findByRole('button', { name: 'Notifications, 3 unread' })).toBeInTheDocument();

    // notification:read with a number above 0 updates the bell count
    await emitNotificationRead(await waitForNotificationSocket(pool), 2);
    expect(await screen.findByRole('button', { name: 'Notifications, 2 unread' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Notifications, 2 unread' }));
    const dialog = await screen.findByRole('dialog', { name: 'Notifications' });

    expect(
      within(dialog).getByRole('link', { name: /Sam Rivera answered your question in DSA Graph Sprint\./ }),
    ).toHaveAttribute('href', '/rooms/dsa-graph-sprint');
    expect(
      within(dialog).getByRole('link', { name: /Your answer was accepted in DSA Graph Sprint\./ }),
    ).toHaveAttribute('href', '/rooms/dsa-graph-sprint');
    expect(
      within(dialog).getByRole('link', { name: /Sam Rivera started studying in Graph Crew\./ }),
    ).toHaveAttribute('href', '/rooms/dsa-graph-sprint');

    // Live entry goes ON TOP of existing entries
    const topLive = makeNotification({
      id: 'live-top',
      type: 'group_invited',
      isRead: false,
      actor: ACTOR,
      room: null,
      group: GROUP,
    });
    await emitNotificationNew(pool.live, topLive, 3);
    const items = await within(dialog).findAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Sam Rivera invited you to Graph Crew.');

    // Reconnect reloads the list and reflects the server's new list
    const afterReconnect = makeNotification({
      id: 'reconnected-1',
      type: 'mention',
      isRead: true,
      actor: { userId: 'user-3', username: 'maya', displayName: 'Maya Chen', avatarUrl: null },
      room: ROOM,
    });
    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [afterReconnect], hasMore: false, unread: 0 },
    });
    await act(async () => {
      pool.live.connected = false;
      pool.live.trigger('disconnect', 'transport close');
      pool.live.connect();
    });
    expect(
      await within(dialog).findByText('Maya Chen mentioned you in DSA Graph Sprint.'),
    ).toBeInTheDocument();
  });

  it('Load more awaits in-flight mark-as-read and preserves live events that arrive during fetchNextPage', async () => {
    const user = userEvent.setup();
    const n1 = makeNotification({ id: 'lm-1', type: 'mention', isRead: false, actor: ACTOR, room: ROOM });
    const n2 = makeNotification({ id: 'lm-2', type: 'answer_accepted', isRead: true, actor: null, room: ROOM });

    let resolveRead!: (res: { status: number; body: unknown }) => void;
    let resolvePage2!: (res: { status: number; body: unknown }) => void;

    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [n1], hasMore: true, unread: 2 },
    });
    stub.setRoute(
      'POST',
      '/api/notifications/read',
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        }),
      { status: 200, body: { ok: true, unread: 1 } },
    );
    stub.setRoute(
      'GET',
      '/api/notifications?before=lm-1',
      () =>
        new Promise((resolve) => {
          resolvePage2 = resolve;
        }),
    );

    renderAt('/explore');
    const bell = await screen.findByRole('button', { name: 'Notifications, 2 unread' });
    await user.click(bell);
    const dialog = await screen.findByRole('dialog', { name: 'Notifications' });
    await waitFor(() => expect(resolveRead).toBeTypeOf('function'));

    // Mark-as-read is in flight; click Load more -> must wait for mark-as-read before requesting page 2
    await user.click(within(dialog).getByRole('button', { name: 'Load more' }));
    expect(stub.calls.some((c) => c.path === '/api/notifications?before=lm-1')).toBe(false);

    // Finish mark-as-read -> now page 2 request fires
    await act(async () => {
      resolveRead({ status: 200, body: { ok: true, unread: 1 } });
    });
    await waitFor(() =>
      expect(stub.calls.some((c) => c.path === '/api/notifications?before=lm-1')).toBe(true),
    );

    // While page 2 is in flight, a live notification arrives
    const duringLoadMore = makeNotification({
      id: 'lm-live',
      type: 'group_invited',
      isRead: false,
      actor: ACTOR,
      room: null,
      group: GROUP,
    });
    await emitNotificationNew(pool.live, duringLoadMore, 2);

    // Resolve page 2 -> live notification must NOT be overwritten/lost, and page 2 item appears
    await act(async () => {
      resolvePage2({
        status: 200,
        body: { ok: true, notifications: [n2], hasMore: false, unread: 1 },
      });
    });

    expect(
      await within(dialog).findByText('Your answer was accepted in DSA Graph Sprint.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('Sam Rivera invited you to Graph Crew.'),
    ).toBeInTheDocument();
  });

  it('chunks markIdsRead into batches of 100 and keeps Mark all as read visible', async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 105 }, (_, i) =>
      makeNotification({
        id: `bulk-${i + 1}`,
        type: 'mention',
        isRead: false,
        actor: ACTOR,
        room: ROOM,
      }),
    );

    let resolveChunk1!: (res: { status: number; body: unknown }) => void;
    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: many, hasMore: false, unread: 105 },
    });
    stub.setRoute(
      'POST',
      '/api/notifications/read',
      () =>
        new Promise((resolve) => {
          resolveChunk1 = resolve;
        }),
      { status: 200, body: { ok: true, unread: 0 } },
    );

    renderAt('/explore');
    await user.click(await screen.findByRole('button', { name: 'Notifications, 105 unread' }));
    const dialog = await screen.findByRole('dialog', { name: 'Notifications' });

    // "Mark all as read" must NOT be hidden when > 100 unread are being chunked
    expect(within(dialog).getByRole('button', { name: 'Mark all as read' })).toBeInTheDocument();

    // First request has at most 100 IDs
    await waitFor(() => {
      const readCalls = stub.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/notifications/read',
      );
      expect(readCalls).toHaveLength(1);
      expect((readCalls[0].jsonBody as { ids: string[] }).ids).toHaveLength(100);
    });

    // Resolve chunk 1 -> second chunk sends the remaining 5 IDs
    await act(async () => {
      resolveChunk1({ status: 200, body: { ok: true, unread: 5 } });
    });

    await waitFor(() => {
      const readCalls = stub.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/notifications/read',
      );
      expect(readCalls).toHaveLength(2);
      expect((readCalls[1].jsonBody as { ids: string[] }).ids).toHaveLength(5);
    });
  });

  it('suppresses toasts on /groups and /groups/:id, re-checks after Focus Mode, and dismisses toasts on panel open', async () => {
    const user = userEvent.setup();

    // 1. On /groups -> group_invited toast suppressed
    const viewGroups = renderAt('/groups');
    await screen.findByRole('button', { name: 'Notifications' });
    await emitNotificationNew(
      await waitForNotificationSocket(pool),
      makeNotification({ id: 'on-groups', type: 'group_invited', actor: ACTOR, room: null, group: GROUP }),
      1,
    );
    expect(screen.queryByText('Sam Rivera invited you to Graph Crew.')).not.toBeInTheDocument();
    viewGroups.unmount();

    // 2. On /groups/group-1 -> mention in group-1 toast suppressed
    pool.reset();
    const viewGroupDetail = renderAt('/groups/group-1');
    await screen.findByRole('button', { name: 'Notifications' });
    await emitNotificationNew(
      await waitForNotificationSocket(pool),
      makeNotification({ id: 'on-group-1', type: 'mention', actor: ACTOR, room: null, group: GROUP }),
      1,
    );
    expect(screen.queryByText('Sam Rivera mentioned you in Graph Crew.')).not.toBeInTheDocument();
    viewGroupDetail.unmount();

    // 3. Opening panel dismisses active notification toasts
    pool.reset();
    const viewExplore = renderAt('/explore');
    await screen.findByText('Explore the Network');
    await emitNotificationNew(
      await waitForNotificationSocket(pool),
      makeNotification({ id: 'dismiss-me', type: 'mention', actor: ACTOR, room: ROOM }),
      1,
    );
    expect(
      await screen.findByText('Sam Rivera mentioned you in DSA Graph Sprint.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Notifications, 1 unread' }));
    await screen.findByRole('dialog', { name: 'Notifications' });
    // Toast is dismissed (only the row inside the dialog remains)
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Open' })).not.toBeInTheDocument();
    });
    viewExplore.unmount();

    // 4. Focus Mode: notification read during focus does NOT toast when focus ends
    pool.reset();
    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room);
    await sendTimer(pool.room, runningTimer('focus'));

    await emitNotificationNew(
      await waitForNotificationSocket(pool),
      makeNotification({
        id: 'focus-read-later',
        type: 'group_invited',
        actor: ACTOR,
        room: null,
        group: GROUP,
      }),
      1,
    );
    // Another tab marks everything read while focus is still running
    await emitNotificationRead(pool.live, 0);

    await endTimer(pool.room, 'focus');
    expect(screen.queryByText('Sam Rivera invited you to Graph Crew.')).not.toBeInTheDocument();
  });

  it('clears list, unread count, and active toasts when switching users', async () => {
    const user = userEvent.setup();
    const user1Notif = makeNotification({
      id: 'u1-notif',
      type: 'mention',
      isRead: false,
      actor: ACTOR,
      room: ROOM,
    });
    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [user1Notif], hasMore: false, unread: 1 },
    });

    renderAt('/explore');
    expect(await screen.findByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument();

    // Live toast arrives for user 1
    await emitNotificationNew(
      await waitForNotificationSocket(pool),
      makeNotification({
        id: 'u1-live',
        type: 'group_invited',
        isRead: false,
        actor: ACTOR,
        room: null,
        group: GROUP,
      }),
      2,
    );
    expect(await screen.findByText('Sam Rivera invited you to Graph Crew.')).toBeInTheDocument();

    // Log out -> active notification toast is dismissed immediately
    await user.click(screen.getByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    await waitFor(() => {
      expect(screen.queryByText('Sam Rivera invited you to Graph Crew.')).not.toBeInTheDocument();
    });

    // Log in as user 2 with 0 notifications -> nothing from user 1 remains
    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [], hasMore: false, unread: 0 },
    });
    await user.click(screen.getByRole('button', { name: /^Login$/i }));
    await user.type(screen.getByPlaceholderText('you@example.com'), fixtureOtherUser.email);
    await user.type(screen.getByLabelText('Password'), 'password123');
    await user.click(screen.getByRole('button', { name: /Sign in/i }));
    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();

    const bellUser2 = await screen.findByRole('button', { name: 'Notifications' });
    expect(bellUser2.textContent?.trim()).toBe('');
    await user.click(bellUser2);
    const dialog = await screen.findByRole('dialog', { name: 'Notifications' });
    expect(
      await within(dialog).findByText(
        'Nothing yet. You see it here when someone mentions you, answers you or invites you.',
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByText('Sam Rivera mentioned you in DSA Graph Sprint.'),
    ).not.toBeInTheDocument();
  });
});
