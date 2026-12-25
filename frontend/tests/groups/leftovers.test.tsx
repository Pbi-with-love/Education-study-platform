import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import { answerJoin, ROOM_PATH } from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { fixturePublicRoom } from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';
import { makeGroup, maya, member, me } from '../helpers/groups';
import {
  GROUP_ID,
  calls,
  expectPath,
  installGroupsApp,
  ok,
  refuse,
  renderPath,
  type GroupsApp,
} from '../helpers/groups-app';

const at = `/api/groups/${GROUP_ID}`;
const PATH = `/groups/${GROUP_ID}`;
const IN_OTHER = 'You are in another room right now. Leave it first.';
const FULL = 'This group is full (12 people).';
const DEAD_LINK =
  "This invite link no longer works. Ask the group's owner or a moderator for a new one.";
const groupRoom = { ...fixturePublicRoom, id: 'room-2', slug: 'group-room' };

let app: GroupsApp;
let media: ReturnType<typeof mockMedia>;
beforeEach(() => {
  pool.reset();
  window.localStorage.clear();
  toast.dismiss();
  media = mockMedia();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  toast.dismiss();
  media.restore();
  app.api.restore();
});

describe('the leave dialog', () => {
  async function openLeave(members = makeGroup('owner').members) {
    const user = userEvent.setup();
    app = installGroupsApp({ group: makeGroup('owner', { members }) });
    await renderPath(PATH);
    await user.click(await screen.findByRole('button', { name: 'Group menu' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Leave group' }));
    await screen.findByRole('dialog');
  }

  async function nowMembers(members: ReturnType<typeof member>[]) {
    app.server.group = makeGroup('owner', { members });
    await act(async () => {
      pool.live.trigger('group:changed', { groupId: GROUP_ID });
    });
  }

  it.each([
    [
      'the last other member leaves',
      [member(me, 'owner'), member(maya, 'member')],
      [member(me, 'owner')],
    ],
    ['someone joins', [member(me, 'owner')], [member(me, 'owner'), member(maya, 'member')]],
  ])('closes with a notice when %s, and never changes its question', async (_name, from, to) => {
    await openLeave(from);
    await nowMembers(to);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent('The group has changed.');
    expect(calls(app, 'POST', `${at}/leave`)).toHaveLength(0);
  });
});

describe('the study room while its state is unknown', () => {
  async function fromAnotherRoom(roomAnswer: Parameters<GroupsApp['api']['setRoute']>[2]) {
    const user = userEvent.setup();
    app = installGroupsApp();
    app.api.setRoute('GET', `${at}/room`, roomAnswer);
    await renderPath(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room);
    await screen.findByText('Live Chat');
    await user.click(screen.getAllByRole('button', { name: 'Groups' })[0]);
    await user.click(await screen.findByRole('link', { name: /DSA Club/ }));
    await screen.findByRole('heading', { level: 3, name: 'Study room' });
    return user;
  }

  it('says nothing about another room while loading', async () => {
    await fromAnotherRoom(() => new Promise<never>(() => {}));
    expect(screen.queryByText(IN_OTHER)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open the study room' })).toBeDisabled();
  });

  it('leaves the button usable after a failed read, and says it once the answer is known', async () => {
    const user = await fromAnotherRoom(refuse(500, 'INTERNAL'));
    await screen.findByText('Could not load this.');
    expect(screen.queryByText(IN_OTHER)).not.toBeInTheDocument();
    app.api.setRoute('POST', `${at}/room`, ok({ room: groupRoom }, 201));
    await user.click(screen.getByRole('button', { name: 'Open the study room' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(IN_OTHER);
    expectPath(PATH);
  });
});

it('asks for the room no more while the tab is hidden', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  app = installGroupsApp();
  await renderPath(PATH);
  await screen.findByRole('button', { name: 'Open the study room' });
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await act(async () => {
    window.dispatchEvent(new Event('visibilitychange'));
  });
  const before = calls(app, 'GET', `${at}/room`).length;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(15_000);
  });
  expect(calls(app, 'GET', `${at}/room`)).toHaveLength(before);
  visibility.mockReturnValue('visible');
  await act(async () => {
    window.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(5_000);
  });
  expect(calls(app, 'GET', `${at}/room`).length).toBeGreaterThan(before);
});

describe('an invitation that is gone after the refusal', () => {
  it.each([
    ['Join DSA Club', 'POST', `${at}/join`],
    ['Decline the invitation to DSA Club', 'DELETE', `${at}/invitations/user-1`],
  ] as const)('keeps the reason on the page: %s', async (button, method, path) => {
    const user = userEvent.setup();
    const { id, name, icon, color } = makeGroup('member');
    app = installGroupsApp({
      summaries: [],
      invitations: [
        {
          group: { id, name, icon, color, memberCount: 12 },
          invitedBy: maya,
          createdAt: '2026-12-20T10:00:00.000Z',
        },
      ],
    });
    app.api.setRoute(method, path, () => {
      app.server.invitations = [];
      return refuse(409, 'GROUP_FULL');
    });
    await renderPath('/groups');
    await user.click(await screen.findByRole('button', { name: button }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: button })).not.toBeInTheDocument(),
    );
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(FULL);
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('the join screen', () => {
  function asGuest(code: string, answer: () => ReturnType<typeof ok>) {
    app = installGroupsApp({ group: makeGroup('member') });
    app.api.setRoute('GET', at, refuse(404, 'GROUP_NOT_FOUND'));
    app.api.setRoute('GET', `${at}/preview?inviteCode=${code}`, answer);
  }
  const preview = (isFull: boolean) =>
    ok({
      group: {
        id: GROUP_ID,
        name: 'DSA Club',
        icon: 'rocket',
        color: 'green',
        memberCount: isFull ? 12 : 5,
        ownerName: 'Maya Chen',
      },
      isMember: false,
      isFull,
    });

  it('says a group filled up only once', async () => {
    const user = userEvent.setup();
    let isFull = false;
    asGuest('abc', () => preview(isFull));
    app.api.setRoute('POST', `${at}/join`, () => {
      isFull = true;
      return refuse(409, 'GROUP_FULL');
    });
    await renderPath(`${PATH}?invite=abc`);
    await user.click(await screen.findByRole('button', { name: 'Join group' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Join group' })).toBeDisabled(),
    );
    expect(screen.getAllByText(FULL)).toHaveLength(1);
  });

  it('reads a code over 64 characters as a dead link', async () => {
    const code = 'x'.repeat(65);
    asGuest(code, () => refuse(400, 'INVALID_INPUT'));
    await renderPath(`${PATH}?invite=${code}`);
    expect(await screen.findByText(DEAD_LINK)).toBeInTheDocument();
  });
});
