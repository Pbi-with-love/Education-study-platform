import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import { answerJoin, ROOM_PATH } from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { mockMedia } from '../helpers/media';
import { makeGroup, maya, member, me } from '../helpers/groups';
import {
  GROUP_ID,
  calls,
  expectPath,
  held,
  installGroupsApp,
  ok,
  refuse,
  renderPath,
  summaryOf,
  type GroupsApp,
} from '../helpers/groups-app';

const at = `/api/groups/${GROUP_ID}`;
const PATH = `/groups/${GROUP_ID}`;
const REMOVED = 'You are no longer in DSA Club.';

let app: GroupsApp;
let media: ReturnType<typeof mockMedia>;
beforeEach(() => {
  pool.reset();
  window.localStorage.clear();
  toast.dismiss();
  media = mockMedia();
});
afterEach(() => {
  toast.dismiss();
  media.restore();
  app.api.restore();
});

async function changed() {
  await act(async () => {
    pool.live.trigger('group:changed', { groupId: GROUP_ID });
  });
}

/** From now on the server treats me as a stranger. */
function removeMe() {
  app.server.summaries = [];
  app.api.setRoute('GET', at, refuse(404, 'GROUP_NOT_FOUND'));
  app.api.setRoute('GET', `${at}/preview`, refuse(404, 'GROUP_NOT_FOUND'));
}

async function openPage(group = makeGroup('owner')) {
  const user = userEvent.setup();
  app = installGroupsApp({ group });
  await renderPath(PATH);
  await screen.findByRole('heading', { level: 2, name: 'DSA Club' });
  return user;
}

describe('group:changed', () => {
  it('loads the list again, without a message for someone else’s groups', async () => {
    app = installGroupsApp();
    await renderPath('/groups');
    await screen.findByRole('link', { name: /DSA Club/ });
    app.server.summaries = [summaryOf({ ...app.server.group, name: 'Graph Club' }, 'owner')];
    await changed();
    expect(await screen.findByRole('link', { name: /Graph Club/ })).toBeInTheDocument();
    app.server.summaries = [];
    await changed();
    expect(await screen.findByText(/You are in no group yet/)).toBeInTheDocument();
    expect(screen.queryByText(/no longer in/)).not.toBeInTheDocument();
  });

  it('loads the open group and its parts again', async () => {
    await openPage();
    app.server.group = { ...app.server.group, name: 'Graph Club' };
    app.server.streak = { ...app.server.streak, weeks: 2, thisWeek: true };
    await changed();
    expect(await screen.findByRole('heading', { level: 2, name: 'Graph Club' })).toBeInTheDocument();
    expect(await screen.findByText('2 weeks in a row')).toBeInTheDocument();
  });

  it('is not beaten by a first load that is still running', async () => {
    app = installGroupsApp();
    const old = held(ok({ groups: [], invitations: [] }));
    app.api.setRoute('GET', '/api/groups', () => old.promise, () =>
      ok({ groups: app.server.summaries, invitations: [] }),
    );
    await renderPath('/groups');
    await screen.findByText('Loading your groups.');
    await changed();
    await old.release();
    expect(await screen.findByRole('link', { name: /DSA Club/ })).toBeInTheDocument();
    expect(screen.queryByText(/You are in no group yet/)).not.toBeInTheDocument();
  });
});

describe('a reconnect', () => {
  it('loads again what may have been missed', async () => {
    await openPage();
    app.server.group = { ...app.server.group, name: 'Graph Club' };
    await act(async () => {
      pool.live.connected = false;
      pool.live.trigger('disconnect', 'transport close');
      window.dispatchEvent(new Event('online'));
    });
    expect(await screen.findByRole('heading', { level: 2, name: 'Graph Club' })).toBeInTheDocument();
  });
});

describe('being removed', () => {
  it('takes me from the page to the list with a message, once', async () => {
    await openPage(makeGroup('member'));
    removeMe();
    await changed();
    await waitFor(() => expectPath('/groups'));
    expect(await screen.findByText(REMOVED)).toBeInTheDocument();
    await changed();
    expect(screen.getAllByText(REMOVED)).toHaveLength(1);
  });

  it('counts when I was invited again at once', async () => {
    await openPage(makeGroup('member'));
    removeMe();
    app.api.setRoute('GET', `${at}/preview`, () =>
      ok({
        group: { ...summaryOf(app.server.group, 'member'), ownerName: maya.displayName },
        isMember: false,
        isFull: false,
      }),
    );
    await changed();
    await waitFor(() => expectPath('/groups'));
    expect(await screen.findByText(REMOVED)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join group' })).not.toBeInTheDocument();
  });
});

describe('leaving while the event is faster than the answer', () => {
  it('shows only my own message', async () => {
    const user = await openPage(makeGroup('member'));
    const wait = held(ok());
    app.api.setRoute('POST', `${at}/leave`, () => {
      removeMe();
      return wait.promise;
    });
    await user.click(screen.getByRole('button', { name: 'Group menu' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Leave group' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Leave group' }));
    await changed();
    expectPath(PATH);
    expect(screen.queryByText(REMOVED)).not.toBeInTheDocument();
    await wait.release();
    await waitFor(() => expectPath('/groups'));
    expect(await screen.findByText('You left DSA Club.')).toBeInTheDocument();
    expect(screen.queryByText(REMOVED)).not.toBeInTheDocument();
  });

  it('tells me I am out when the answer was lost but it worked', async () => {
    const user = await openPage(makeGroup('member'));
    app.api.setRoute('POST', `${at}/leave`, () => {
      removeMe();
      return refuse(502, 'INTERNAL');
    });
    await user.click(screen.getByRole('button', { name: 'Group menu' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Leave group' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Leave group' }));
    await waitFor(() => expectPath('/groups'));
    expect(await screen.findByText(REMOVED)).toBeInTheDocument();
  });
});

describe('my own command, seen as an event before its answer', () => {
  it('closes on the answer, not on the event', async () => {
    const user = await openPage(makeGroup('owner'));
    const wait = held(ok());
    app.api.setRoute('DELETE', `${at}/members/user-3`, () => {
      app.server.group = makeGroup('owner', {
        members: [member(me, 'owner'), member(maya, 'moderator')],
      });
      return wait.promise;
    });
    await user.click(screen.getByRole('button', { name: 'Actions for Sam Lee' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove from group' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove from group' }),
    );
    await changed();
    expect(screen.getByRole('button', { name: 'Removing...' })).toBeDisabled();
    await wait.release();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Sam Lee was removed.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('my rights follow at once', () => {
  async function openRemove(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: 'Actions for Sam Lee' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove from group' }));
    await screen.findByRole('dialog');
  }

  it('closes a dialog I may no longer use, and says why', async () => {
    const user = await openPage(makeGroup('moderator'));
    await openRemove(user);
    app.server.group = makeGroup('member');
    await changed();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent('Your role in this group has changed.');
    expect(calls(app, 'DELETE', `${at}/members/user-3`)).toHaveLength(0);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Actions for Sam Lee' })).toHaveFocus(),
    );
  });

  it('closes a dialog about someone who left', async () => {
    const user = await openPage(makeGroup('moderator'));
    await openRemove(user);
    app.server.group = makeGroup('moderator', {
      members: [member(maya, 'owner'), member(me, 'moderator')],
    });
    await changed();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent('This person is no longer in the group.');
  });

  it('closes the invite dialog for someone who lost the role', async () => {
    const user = await openPage(makeGroup('moderator'));
    await user.click(screen.getByRole('button', { name: 'Invite' }));
    await screen.findByRole('dialog', { name: 'Invite people' });
    app.server.group = makeGroup('member');
    await changed();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent('Your role in this group has changed.');
  });

  it('gives a new owner the tools and empties an open menu', async () => {
    const user = await openPage(makeGroup('moderator'));
    await user.click(screen.getByRole('button', { name: 'Actions for Sam Lee' }));
    expect(screen.getAllByRole('menuitem')).toHaveLength(2);
    app.server.group = makeGroup('owner');
    await changed();
    await waitFor(() => expect(screen.getAllByRole('menuitem')).toHaveLength(4));
    app.server.group = makeGroup('member');
    await changed();
    await waitFor(() =>
      expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Report']),
    );
  });
});

describe('in the group room', () => {
  it('ends the stay with the reason when I leave the group', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    await renderPath(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room);
    await screen.findByText('Live Chat');
    await act(async () => {
      pool.room.trigger('member:removed', { roomId: 'room-1', userId: 'user-1', reason: 'left_group' });
    });
    expect(
      await screen.findByText('You are no longer in the group this room belongs to.'),
    ).toBeInTheDocument();
  });
});
