import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { makeGroup, maya } from '../helpers/groups';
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

let app: GroupsApp;
afterEach(() => app.api.restore());

const EMPTY = 'You are in no group yet. Make one for the people you study with.';
const ADMIN_LINE =
  "Admins of Nexus can look into the group's room when needed, as a viewer without a name. Each time is logged with a reason.";
const SEE_LINE =
  "Members can see your name, when you study in the group's room, and your focus minutes there.";

const brief = { id: GROUP_ID, name: 'DSA Club', icon: 'rocket', color: 'green', memberCount: 5 } as const;
const invitation = { group: brief, invitedBy: maya, createdAt: '2026-12-20T10:00:00.000Z' };

const create = () => screen.getByRole('button', { name: 'Create a group' });

describe('navigation', () => {
  it('has Groups last in the sidebar and in the phone bar, and it opens the list', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    await renderPath('/explore');
    // Notes (041) and Community (046/047) follow Groups in the rail only; the phone bar ends with Groups.
    const bar = ['Explore', 'Dashboard', 'Profile', 'Study Room', 'Groups'];
    for (const [name, expected] of [
      ['Primary navigation', [...bar, 'Notes', 'Community']],
      ['Mobile navigation', bar],
    ] as const) {
      const nav = await screen.findByRole('navigation', { name });
      const labels = within(nav)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label') ?? b.textContent);
      const own = labels.filter((l) => !['Go to Landing', 'Settings', 'Log out'].includes(l ?? ''));
      expect(own).toEqual(expected);
    }
    const mobile = screen.getByRole('navigation', { name: 'Mobile navigation' });
    await user.click(within(mobile).getByRole('button', { name: 'Groups' }));
    expectPath('/groups');
    expect(await screen.findByRole('heading', { level: 2, name: 'Groups' })).toBeInTheDocument();
    expect(within(mobile).getByRole('button', { name: 'Groups' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 1, name: 'Groups' })).toBeInTheDocument();
  });
});

describe('the list', () => {
  it('says it is loading', async () => {
    app = installGroupsApp();
    const wait = held(ok({ groups: [], invitations: [] }));
    app.api.setRoute('GET', '/api/groups', () => wait.promise);
    await renderPath('/groups');
    expect(await screen.findByText('Loading your groups.')).toHaveAttribute('role', 'status');
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    await wait.release();
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
  });

  it('shows each group with members and my role, as a link', async () => {
    const group = makeGroup('owner');
    app = installGroupsApp({
      summaries: [
        summaryOf(group, 'owner'),
        { ...summaryOf(group, 'moderator'), id: 'g2', name: 'Graphs' },
        { ...summaryOf(group, 'member'), id: 'g3', name: 'Proofs' },
      ],
    });
    await renderPath('/groups');
    const first = await screen.findByRole('link', { name: /DSA Club/ });
    expect(first).toHaveAttribute('href', `/groups/${GROUP_ID}`);
    expect(first).toHaveTextContent('3 of 12 members');
    expect(first).toHaveTextContent('Owner');
    expect(screen.getByRole('link', { name: /Graphs/ })).toHaveTextContent('Moderator');
    const plain = screen.getByRole('link', { name: /Proofs/ });
    expect(plain).not.toHaveTextContent('Owner');
    expect(plain).not.toHaveTextContent('Moderator');
    expect(plain).not.toHaveTextContent('Member ');
    expect(screen.queryByText('Invitations')).not.toBeInTheDocument();
  });

  it('opens a group', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    await renderPath('/groups');
    await user.click(await screen.findByRole('link', { name: /DSA Club/ }));
    expectPath(`/groups/${GROUP_ID}`);
  });

  it('is empty with one sentence and one button', async () => {
    app = installGroupsApp({ summaries: [] });
    await renderPath('/groups');
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Create a group' })).toHaveLength(1);
    expect(screen.queryByRole('link', { name: /members/ })).not.toBeInTheDocument();
  });

  it('can be loaded again after a failure, and creating still works', async () => {
    const user = userEvent.setup();
    app = installGroupsApp();
    app.api.setRoute(
      'GET',
      '/api/groups',
      refuse(500, 'INTERNAL'),
      () => ok({ groups: [], invitations: [] }),
    );
    await renderPath('/groups');
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    expect(create()).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
  });
});

describe('invitations', () => {
  it('stand on top with who invited, and say what members see', async () => {
    app = installGroupsApp({
      invitations: [
        invitation,
        { group: { ...brief, id: 'g2', name: 'Graphs', memberCount: 1 }, invitedBy: null, createdAt: invitation.createdAt },
      ],
    });
    await renderPath('/groups');
    expect(await screen.findByText('5 of 12 members · Maya Chen invited you')).toBeInTheDocument();
    expect(screen.getByText('1 of 12 members · You were invited')).toBeInTheDocument();
    expect(screen.getByText(SEE_LINE)).toBeInTheDocument();
    expect(screen.getByText(ADMIN_LINE)).toBeInTheDocument();
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['Invitations', 'Your groups']);
  });

  it('joins, once, and opens the group', async () => {
    const user = userEvent.setup();
    app = installGroupsApp({ summaries: [], invitations: [invitation] });
    const wait = held(ok({ group: app.server.group }));
    app.api.setRoute('POST', `/api/groups/${GROUP_ID}/join`, () => wait.promise);
    await renderPath('/groups');
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    await user.dblClick(screen.getByRole('button', { name: 'Join DSA Club' }));
    expect(screen.getByRole('button', { name: 'Join DSA Club' })).toHaveTextContent('Joining...');
    expect(screen.getByRole('button', { name: 'Join DSA Club' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Decline the invitation to DSA Club' })).toBeDisabled();
    await wait.release();
    await waitFor(() => expectPath(`/groups/${GROUP_ID}`));
    const sent = calls(app, 'POST', `/api/groups/${GROUP_ID}/join`);
    expect(sent).toHaveLength(1);
    expect(sent[0].jsonBody).toEqual({});
  });

  it('declines, keeps me on the page and moves focus to my groups', async () => {
    const user = userEvent.setup();
    app = installGroupsApp({ invitations: [invitation] });
    app.api.setRoute('DELETE', `/api/groups/${GROUP_ID}/invitations/user-1`, () => {
      app.server.invitations = [];
      return ok();
    });
    await renderPath('/groups');
    await user.click(await screen.findByRole('button', { name: 'Decline the invitation to DSA Club' }));
    expect(await screen.findByText('Invitation declined.')).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('button', { name: 'Join DSA Club' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your groups' })).toHaveFocus();
    expectPath('/groups');
  });

  it('shows a refused join inside its row', async () => {
    const user = userEvent.setup();
    app = installGroupsApp({ invitations: [{ ...invitation, group: { ...brief, memberCount: 12 } }] });
    app.api.setRoute('POST', `/api/groups/${GROUP_ID}/join`, refuse(409, 'GROUP_FULL'));
    await renderPath('/groups');
    await user.click(await screen.findByRole('button', { name: 'Join DSA Club' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This group is full (12 people).');
    expect(screen.getByRole('button', { name: 'Join DSA Club' })).toBeEnabled();
    expectPath('/groups');
  });
});

describe('the create form', () => {
  const open = async () => {
    const user = userEvent.setup();
    await renderPath('/groups');
    await user.click(await screen.findByRole('button', { name: 'Create a group' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create a group' });
    return { user, dialog };
  };

  it('preselects the first icon and colour, names them and says who can look in', async () => {
    app = installGroupsApp();
    const { dialog } = await open();
    const inside = within(dialog);
    expect(inside.getByRole('radio', { name: 'Book' })).toBeChecked();
    expect(inside.getByRole('radio', { name: 'Lilac' })).toBeChecked();
    expect(inside.getByRole('group', { name: 'Icon: Book' })).toBeInTheDocument();
    expect(inside.getByRole('group', { name: 'Colour: Lilac' })).toBeInTheDocument();
    expect(inside.getAllByRole('radio')).toHaveLength(20);
    expect(inside.getByText('Group name')).toBeInTheDocument();
    expect(inside.getByRole('textbox', { name: 'Name' })).toHaveAttribute('maxlength', '60');
    expect(inside.getByText(ADMIN_LINE)).toBeInTheDocument();
  });

  it('is filled by keyboard and opens the new group', async () => {
    app = installGroupsApp({ summaries: [] });
    app.api.setRoute('POST', '/api/groups', () => ok({ group: app.server.group }, 201));
    const { user, dialog } = await open();
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    await user.click(name);
    await user.keyboard('DSA Club');
    expect(within(dialog).getAllByText('DSA Club').length).toBeGreaterThan(0);
    await user.tab();
    expect(within(dialog).getByRole('radio', { name: 'Book' })).toHaveFocus();
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}');
    expect(within(dialog).getByRole('radio', { name: 'Rocket' })).toBeChecked();
    await user.tab();
    expect(within(dialog).getByRole('radio', { name: 'Lilac' })).toHaveFocus();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(within(dialog).getByRole('group', { name: 'Colour: Green' })).toBeInTheDocument();
    await user.keyboard('{Enter}');
    await waitFor(() => expectPath(`/groups/${GROUP_ID}`));
    expect(calls(app, 'POST', '/api/groups').map((c) => c.jsonBody)).toEqual([
      { name: 'DSA Club', icon: 'rocket', color: 'green' },
    ]);
  });

  it('asks for a name at the field and sends nothing', async () => {
    app = installGroupsApp();
    const { user, dialog } = await open();
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    await user.type(name, '   ');
    await user.click(within(dialog).getByRole('button', { name: 'Create group' }));
    expect(within(dialog).getByText('Give your group a name.')).toBeInTheDocument();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription('Give your group a name.');
    expect(name).toHaveFocus();
    expect(calls(app, 'POST', '/api/groups')).toHaveLength(0);
  });

  it('keeps the input after a refusal and sends one request for two clicks', async () => {
    app = installGroupsApp();
    const wait = held(refuse(500, 'INTERNAL'));
    app.api.setRoute('POST', '/api/groups', () => wait.promise);
    const { user, dialog } = await open();
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'DSA Club');
    const submit = within(dialog).getByRole('button', { name: 'Create group' });
    await user.dblClick(submit);
    expect(within(dialog).getByRole('button', { name: 'Creating...' })).toBeDisabled();
    await wait.release();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Something went wrong on our side. Please try again.',
    );
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('DSA Club');
    expect(calls(app, 'POST', '/api/groups')).toHaveLength(1);
  });

  it('closes with Cancel, gives focus back and starts empty again', async () => {
    app = installGroupsApp();
    const { user, dialog } = await open();
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Draft');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(create()).toHaveFocus();
    await user.click(create());
    expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('');
  });
});
