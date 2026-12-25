import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GroupRole } from '@nexus/contracts';
import { makeGroup, maya, member, me, sam } from '../helpers/groups';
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

const at = `/api/groups/${GROUP_ID}`;
const LINK = `${window.location.origin}/groups/${GROUP_ID}?invite=CODE1`;
const inviteLink = { code: 'CODE1', expiresAt: '2027-01-01T10:00:00.000Z' };

let app: GroupsApp;
afterEach(() => {
  toast.dismiss();
  app.api.restore();
});

async function openAs(role: GroupRole, overrides: Parameters<typeof makeGroup>[1] = {}) {
  const user = userEvent.setup();
  app = installGroupsApp({ group: makeGroup(role, overrides) });
  await renderPath(`/groups/${GROUP_ID}`);
  await screen.findByRole('heading', { level: 2, name: 'DSA Club' });
  return user;
}

type User = ReturnType<typeof userEvent.setup>;

async function choose(user: User, menu: string, item: string) {
  await user.click(screen.getByRole('button', { name: menu }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
const membersTitle = () => screen.getByRole('heading', { level: 3, name: 'Members' });

/** A command that changes the group on the server, as the real one would. */
function answer(method: string, path: string, change: () => void) {
  app.api.setRoute(method, path, () => {
    change();
    return ok({ group: app.server.group });
  });
}

describe('making an owner or a moderator', () => {
  it('asks first, says what follows, hands over and takes my tools away', async () => {
    const user = await openAs('owner');
    answer('PUT', `${at}/owner`, () => {
      app.server.group = makeGroup('member');
    });
    await choose(user, 'Actions for Maya Chen', 'Make owner');
    const dialog = await screen.findByRole('dialog', { name: 'Make Maya Chen the owner?' });
    expect(within(dialog).getByText('You stay in the group as an ordinary member.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(calls(app, 'PUT', `${at}/owner`)).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Make owner' }));
    await gone();
    expect(calls(app, 'PUT', `${at}/owner`)[0].jsonBody).toEqual({ userId: maya.userId });
    expect(await screen.findByText('Maya Chen is now the owner.')).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('button', { name: 'Invite' })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Actions for Maya Chen' })).toHaveFocus(),
    );
    await user.click(screen.getByRole('button', { name: 'Actions for Maya Chen' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Report']);
  });

  it('says what a moderator may do before making one', async () => {
    const user = await openAs('owner');
    answer('PATCH', `${at}/members/${sam.userId}`, () => {});
    await choose(user, 'Actions for Sam Lee', 'Make moderator');
    const dialog = await screen.findByRole('dialog', { name: 'Make Sam Lee a moderator?' });
    expect(
      within(dialog).getByText(
        'They can invite people, remove members, delete messages and read reports in this group. In the group\'s room they have no extra rights.',
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Make moderator' }));
    await gone();
    expect(calls(app, 'PATCH', `${at}/members/${sam.userId}`)[0].jsonBody).toEqual({ role: 'moderator' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Actions for Sam Lee' })).toHaveFocus(),
    );
  });

  it('removes a moderator at once, without a dialog', async () => {
    const user = await openAs('owner');
    answer('PATCH', `${at}/members/${maya.userId}`, () => {});
    await choose(user, 'Actions for Maya Chen', 'Remove as moderator');
    expect(await screen.findByText('Maya Chen is no longer a moderator.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls(app, 'PATCH', `${at}/members/${maya.userId}`)[0].jsonBody).toEqual({ role: 'member' });
  });
});

describe('removing', () => {
  it('asks, sends once and gives focus to the members when the person is gone', async () => {
    const user = await openAs('moderator');
    const wait = held(ok());
    app.api.setRoute('DELETE', `${at}/members/${sam.userId}`, () => wait.promise);
    await choose(user, 'Actions for Sam Lee', 'Remove from group');
    const dialog = await screen.findByRole('dialog', { name: 'Remove Sam Lee from the group?' });
    expect(
      within(dialog).getByText('They leave the group and its room at once. The invite link stops working.'),
    ).toBeInTheDocument();
    await user.dblClick(within(dialog).getByRole('button', { name: 'Remove from group' }));
    expect(within(dialog).getByRole('button', { name: 'Removing...' })).toBeDisabled();
    app.server.group = makeGroup('moderator', {
      members: [member(maya, 'owner'), member(me, 'moderator')],
    });
    await wait.release();
    await gone();
    expect(calls(app, 'DELETE', `${at}/members/${sam.userId}`)).toHaveLength(1);
    expect(await screen.findByText('Sam Lee was removed.')).toBeInTheDocument();
    await waitFor(() => expect(membersTitle()).toHaveFocus());
  });

  it.each([
    ['NOT_MODERATOR', 'Only the owner or a moderator can do this.'],
    ['INVALID_TARGET', "You can't do this to this person."],
    ['MEMBER_NOT_FOUND', 'This person is no longer in the group.'],
  ])('shows %s on the page and loads the group again', async (code, text) => {
    const user = await openAs('moderator');
    app.api.setRoute('DELETE', `${at}/members/${sam.userId}`, () => {
      app.server.group = makeGroup('member');
      return refuse(code === 'MEMBER_NOT_FOUND' ? 404 : 403, code);
    });
    await choose(user, 'Actions for Sam Lee', 'Remove from group');
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove from group' }),
    );
    await gone();
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByRole('button', { name: 'Invite' })).not.toBeInTheDocument();
  });

  it('says NOT_OWNER in the same way', async () => {
    const user = await openAs('owner');
    app.api.setRoute('PUT', `${at}/owner`, refuse(403, 'NOT_OWNER'));
    await choose(user, 'Actions for Maya Chen', 'Make owner');
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Make owner' }));
    await gone();
    expect(await screen.findByRole('alert')).toHaveTextContent('Only the owner can do this.');
  });

  it('keeps any other failure in the dialog', async () => {
    const user = await openAs('owner');
    app.api.setRoute('DELETE', `${at}/members/${sam.userId}`, refuse(500, 'INTERNAL'));
    await choose(user, 'Actions for Sam Lee', 'Remove from group');
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Remove from group' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Something went wrong on our side.');
  });
});

describe('editing', () => {
  it('opens with the values of the group and sends only what changed', async () => {
    const user = await openAs('owner');
    answer('PATCH', at, () => {
      app.server.group = { ...app.server.group, name: 'Graph Club' };
    });
    await choose(user, 'Group menu', 'Edit group');
    const dialog = await screen.findByRole('dialog', { name: 'Edit group' });
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue('DSA Club');
    expect(within(dialog).getByRole('radio', { name: 'Rocket' })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: 'Green' })).toBeChecked();
    await user.clear(name);
    await user.type(name, 'Graph Club');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await gone();
    expect(calls(app, 'PATCH', at).map((c) => c.jsonBody)).toEqual([{ name: 'Graph Club' }]);
    expect(await screen.findByRole('heading', { level: 2, name: 'Graph Club' })).toBeInTheDocument();
    expect(screen.getByText('Saved.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Group menu' })).toHaveFocus());
  });

  it('just closes when nothing changed', async () => {
    const user = await openAs('owner');
    await choose(user, 'Group menu', 'Edit group');
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }));
    await gone();
    expect(calls(app, 'PATCH', at)).toHaveLength(0);
  });
});

describe('leaving', () => {
  it.each(['member', 'moderator'] as const)('lets a %s leave with a new invite needed to return', async (role) => {
    const user = await openAs(role);
    app.api.setRoute('POST', `${at}/leave`, () => {
      app.server.summaries = [];
      return ok();
    });
    await choose(user, 'Group menu', 'Leave group');
    const dialog = await screen.findByRole('dialog', { name: 'Leave DSA Club?' });
    expect(within(dialog).getByText('To come back you need a new invite.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Leave group' }));
    await waitFor(() => expectPath('/groups'));
    expect(await screen.findByText('You left DSA Club.')).toBeInTheDocument();
    expect(await screen.findByText(/You are in no group yet/)).toBeInTheDocument();
    expect(screen.queryByText(/no longer in/)).not.toBeInTheDocument();
  });

  it('sends the owner of a group with others to the members first', async () => {
    const user = await openAs('owner');
    await choose(user, 'Group menu', 'Leave group');
    const dialog = await screen.findByRole('dialog', { name: 'Choose a new owner first.' });
    await user.click(within(dialog).getByRole('button', { name: 'Go to members' }));
    await gone();
    await waitFor(() => expect(membersTitle()).toHaveFocus());
    expect(calls(app, 'POST', `${at}/leave`)).toHaveLength(0);
  });

  it('tells the last member that the group goes', async () => {
    const user = await openAs('owner', { members: [member(me, 'owner')] });
    app.api.setRoute('POST', `${at}/leave`, () => ok());
    await choose(user, 'Group menu', 'Leave group');
    const dialog = await screen.findByRole('dialog', { name: 'Leave and delete DSA Club?' });
    expect(
      within(dialog).getByText(
        'You are the last member. Leaving deletes the group and its chat. Your study minutes stay.',
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Leave and delete' }));
    await waitFor(() => expectPath('/groups'));
  });

  it('turns to choosing an owner when someone joined meanwhile', async () => {
    const user = await openAs('owner', { members: [member(me, 'owner')] });
    app.api.setRoute('POST', `${at}/leave`, () => {
      app.server.group = makeGroup('owner');
      return refuse(409, 'OWNER_MUST_HAND_OVER');
    });
    await choose(user, 'Group menu', 'Leave group');
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Leave and delete' }),
    );
    expect(await screen.findByRole('dialog', { name: 'Choose a new owner first.' })).toBeInTheDocument();
    expectPath(`/groups/${GROUP_ID}`);
  });
});

describe('inviting by link', () => {
  async function openInvite(role: GroupRole = 'owner', overrides = {}) {
    const user = await openAs(role, overrides);
    await user.click(screen.getByRole('button', { name: 'Invite' }));
    return { user, dialog: await screen.findByRole('dialog', { name: 'Invite people' }) };
  }

  it('creates a link, copies it and says until when it works', async () => {
    const { user, dialog } = await openInvite('moderator');
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    answer('POST', `${at}/invite-link`, () => {
      app.server.group = { ...app.server.group, inviteLink };
    });
    app.api.setRoute('POST', `${at}/invite-link`, () => {
      app.server.group = { ...app.server.group, inviteLink };
      return ok({ inviteLink }, 201);
    });
    await user.click(within(dialog).getByRole('button', { name: 'Create invite link' }));
    expect(await within(dialog).findByRole('textbox', { name: 'Invite link' })).toHaveValue(LINK);
    expect(write).toHaveBeenCalledWith(LINK);
    expect(within(dialog).getByText('Works until 1 Jan 2027')).toBeInTheDocument();
    expect(within(dialog).getByText('New link: the old link stops working.')).toBeInTheDocument();
    for (const name of ['Copy link', 'New link', 'Withdraw']) {
      expect(within(dialog).getByRole('button', { name })).toBeEnabled();
    }
  });

  it('selects the link for copying by hand when the clipboard refuses', async () => {
    const { user, dialog } = await openInvite('owner', { inviteLink });
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    await user.click(within(dialog).getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(within(dialog).getByRole('textbox', { name: 'Invite link' })).toHaveFocus());
    expect(within(dialog).getByText(/Press .*C to copy/)).toBeInTheDocument();
  });

  it('asks before withdrawing and keeps the invite dialog', async () => {
    const { user, dialog } = await openInvite('owner', { inviteLink });
    answer('DELETE', `${at}/invite-link`, () => {
      app.server.group = { ...app.server.group, inviteLink: null };
    });
    await user.click(within(dialog).getByRole('button', { name: 'Withdraw' }));
    const confirm = await screen.findByRole('dialog', { name: 'Withdraw this link?' });
    expect(within(confirm).getByText('Nobody can join with it any more. Members stay.')).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Withdraw' }));
    const create = await screen.findByRole('button', { name: 'Create invite link' });
    await waitFor(() => expect(create).toHaveFocus());
    expect(screen.getByText('Link withdrawn.')).toBeInTheDocument();
  });

  it('closes and says why when my right is gone', async () => {
    const { user, dialog } = await openInvite('moderator');
    app.api.setRoute('POST', `${at}/invite-link`, () => {
      app.server.group = makeGroup('member');
      return refuse(403, 'NOT_MODERATOR');
    });
    await user.click(within(dialog).getByRole('button', { name: 'Create invite link' }));
    await gone();
    expect(await screen.findByRole('alert')).toHaveTextContent('Only the owner or a moderator can do this.');
  });

  it('returns focus to Invite when closed', async () => {
    const { user } = await openInvite();
    await user.keyboard('{Escape}');
    await gone();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Invite' })).toHaveFocus());
  });
});

describe('inviting by username', () => {
  async function openInvite(overrides = {}) {
    const user = await openAs('owner', overrides);
    await user.click(screen.getByRole('button', { name: 'Invite' }));
    const dialog = await screen.findByRole('dialog', { name: 'Invite people' });
    const field = within(dialog).getByRole('textbox', { name: 'Username' });
    return { user, dialog, field };
  }

  it('drops the @, empties the field and says it was sent', async () => {
    const { user, dialog, field } = await openInvite();
    answer('POST', `${at}/invitations`, () => {});
    await user.type(field, '  @liwei {Enter}');
    expect(await within(dialog).findByText('Invitation sent to liwei.')).toBeInTheDocument();
    expect(field).toHaveValue('');
    expect(calls(app, 'POST', `${at}/invitations`)[0].jsonBody).toEqual({ username: 'liwei' });
    expect(within(dialog).getByRole('button', { name: 'Send invitation' })).toBeDisabled();
  });

  it.each([
    [404, 'USER_NOT_FOUND', 'There is no user with this username.'],
    [409, 'ALREADY_MEMBER', 'This person is already in the group.'],
    [429, 'RATE_LIMITED', 'You sent many invitations. Wait 10 minutes and try again.'],
  ])('shows %i %s at the field and keeps the text', async (status, code, text) => {
    const { user, dialog, field } = await openInvite();
    app.api.setRoute('POST', `${at}/invitations`, refuse(status, code));
    await user.type(field, 'liwei{Enter}');
    expect(await within(dialog).findByText(text)).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription(text);
    expect(field).toHaveValue('liwei');
  });

  it('lists waiting invitations with Take back', async () => {
    const person = { userId: 'user-9', username: 'liwei', displayName: 'Li Wei', avatarUrl: null };
    const { user, dialog } = await openInvite({
      invitations: [{ person, createdAt: '2026-12-20T10:00:00.000Z' }],
    });
    answer('DELETE', `${at}/invitations/user-9`, () => {
      app.server.group = { ...app.server.group, invitations: [] };
    });
    await user.click(within(dialog).getByRole('button', { name: 'Take back the invitation for Li Wei' }));
    expect(await within(dialog).findByText('Invitation taken back.')).toBeInTheDocument();
    expect(within(dialog).queryByText('Li Wei')).not.toBeInTheDocument();
  });

  it('shows only that a full group is full, and the waiting list', async () => {
    const person = { userId: 'user-9', username: 'liwei', displayName: 'Li Wei', avatarUrl: null };
    const members = [
      member(me, 'owner'),
      ...Array.from({ length: 11 }, (_, i) =>
        member({ ...sam, userId: `u${i}`, displayName: `Person ${i}` }, 'member'),
      ),
    ];
    const user = await openAs('owner', {
      members,
      invitations: [{ person, createdAt: '2026-12-20T10:00:00.000Z' }],
    });
    await user.click(screen.getByRole('button', { name: 'Invite' }));
    const dialog = await screen.findByRole('dialog', { name: 'Invite people' });
    expect(within(dialog).getByText('This group is full (12 people).')).toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox', { name: 'Username' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Create invite link' })).not.toBeInTheDocument();
    expect(within(dialog).getByText('Li Wei')).toBeInTheDocument();
  });
});
