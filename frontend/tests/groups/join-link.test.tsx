import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixtureUser } from '../helpers/fixtures';
import { makeGroup } from '../helpers/groups';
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
const CODE = 'SECRET-code-123';
const PATH = `/groups/${GROUP_ID}`;
const WITH_CODE = `${PATH}?invite=${CODE}`;
const SEE_LINE =
  "Members can see your name, when you study in the group's room, and your focus minutes there.";
const ADMIN_LINE =
  "Admins of Nexus can look into the group's room when needed, as a viewer without a name. Each time is logged with a reason.";
const DEAD_LINK = "This invite link no longer works. Ask the group's owner or a moderator for a new one.";
const NOT_FOUND = 'This group does not exist, or you are not in it.';

const preview = (extra: object = {}) =>
  ok({
    group: { id: GROUP_ID, name: 'DSA Club', icon: 'rocket', color: 'green', memberCount: 5, ownerName: 'Maya Chen' },
    isMember: false,
    isFull: false,
    ...extra,
  });

let app: GroupsApp;
afterEach(() => {
  app.api.restore();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

/** Not a member until the join is answered. */
function asGuest(code = CODE) {
  app = installGroupsApp({ group: makeGroup('member') });
  let joined = false;
  app.api.setRoute('GET', at, () =>
    joined ? ok({ group: app.server.group }) : refuse(404, 'GROUP_NOT_FOUND'),
  );
  app.api.setRoute('GET', `${at}/preview?inviteCode=${code}`, preview());
  app.api.setRoute('GET', `${at}/preview`, refuse(404, 'GROUP_NOT_FOUND'));
  app.api.setRoute('POST', `${at}/join`, () => {
    joined = true;
    return ok({ group: app.server.group });
  });
  return () => {
    joined = true;
  };
}

const joinButton = () => screen.getByRole('button', { name: 'Join group' });
const posts = () => app.api.calls.filter((c) => c.method === 'POST' && c.path.startsWith(at));

describe('the join screen', () => {
  it('shows who and how many, and what members see; nothing joins by itself', async () => {
    asGuest();
    await renderPath(WITH_CODE);
    expect(await screen.findByRole('heading', { level: 2, name: 'DSA Club' })).toBeInTheDocument();
    expect(screen.getByText('Study group')).toBeInTheDocument();
    expect(screen.getByText('Owner: Maya Chen · 5 of 12 members')).toBeInTheDocument();
    expect(screen.getByText(SEE_LINE)).toBeInTheDocument();
    expect(screen.getByText(ADMIN_LINE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to groups' })).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    expectPath(WITH_CODE);
  });

  it('joins once with the code, opens the group and takes the code out of the address', async () => {
    const user = userEvent.setup();
    const joined = asGuest();
    const wait = held(ok({ group: app.server.group }));
    app.api.setRoute('POST', `${at}/join`, () => wait.promise);
    await renderPath(WITH_CODE);
    await screen.findByRole('button', { name: 'Join group' });
    await user.dblClick(joinButton());
    expect(screen.getByRole('button', { name: 'Joining...' })).toBeDisabled();
    joined();
    await wait.release();
    expect(await screen.findByRole('heading', { level: 3, name: 'Members' })).toBeInTheDocument();
    await waitFor(() => expectPath(PATH));
    expect(calls(app, 'POST', `${at}/join`).map((c) => c.jsonBody)).toEqual([{ inviteCode: CODE }]);
  });

  it('serves a personal invitation without a code', async () => {
    const user = userEvent.setup();
    asGuest();
    app.api.setRoute('GET', `${at}/preview`, preview());
    await renderPath(PATH);
    await user.click(await screen.findByRole('button', { name: 'Join group' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Members' })).toBeInTheDocument();
    expect(calls(app, 'POST', `${at}/join`)[0].jsonBody).toEqual({});
  });

  it('does not lose the screen on a window focus', async () => {
    asGuest();
    await renderPath(WITH_CODE);
    await screen.findByRole('button', { name: 'Join group' });
    const wait = held(refuse(404, 'GROUP_NOT_FOUND'));
    app.api.setRoute('GET', at, () => wait.promise);
    await act(async () => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    expect(joinButton()).toBeEnabled();
    expect(screen.queryByText('Loading group...')).not.toBeInTheDocument();
    await wait.release();
    expect(joinButton()).toBeEnabled();
  });

  it('cannot join a full group and says why', async () => {
    asGuest();
    app.api.setRoute('GET', `${at}/preview?inviteCode=${CODE}`, preview({ isFull: true }));
    await renderPath(WITH_CODE);
    const button = await screen.findByRole('button', { name: 'Join group' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('This group is full (12 people).');
  });

  it('says it when the group filled up at the click', async () => {
    const user = userEvent.setup();
    asGuest();
    app.api.setRoute('POST', `${at}/join`, refuse(409, 'GROUP_FULL'));
    await renderPath(WITH_CODE);
    await user.click(await screen.findByRole('button', { name: 'Join group' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This group is full (12 people).');
  });

  it('shows the dead link when it died before the click', async () => {
    const user = userEvent.setup();
    asGuest();
    await renderPath(WITH_CODE);
    await screen.findByRole('button', { name: 'Join group' });
    app.api.setRoute('GET', `${at}/preview?inviteCode=${CODE}`, refuse(403, 'INVITE_INVALID'));
    app.api.setRoute('POST', `${at}/join`, refuse(403, 'INVITE_INVALID'));
    await user.click(joinButton());
    expect(await screen.findByText(DEAD_LINK)).toBeInTheDocument();
    expect(screen.queryByText('DSA Club')).not.toBeInTheDocument();
  });
});

describe('refusals', () => {
  it.each([
    ['a dead link', WITH_CODE, 403, 'INVITE_INVALID', DEAD_LINK],
    ['no group for me', PATH, 404, 'GROUP_NOT_FOUND', NOT_FOUND],
  ])('%s: one sentence and nothing about the group', async (_name, path, status, code, text) => {
    const user = userEvent.setup();
    asGuest();
    app.api.setRoute('GET', `${at}/preview?inviteCode=${CODE}`, refuse(status, code));
    await renderPath(path);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Study group' })).toBeInTheDocument();
    expect(screen.queryByText('DSA Club')).not.toBeInTheDocument();
    expect(screen.queryByText(/members/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to groups' }));
    expectPath('/groups');
  });

  it('treats a malformed id as a group that does not exist', async () => {
    app = installGroupsApp();
    app.api.setRoute('GET', '/api/groups/nonsense', refuse(400, 'INVALID_INPUT'));
    await renderPath('/groups/nonsense');
    expect(await screen.findByText(NOT_FOUND)).toBeInTheDocument();
  });
});

describe('already a member', () => {
  it('opens the group and drops the code, without joining', async () => {
    app = installGroupsApp({ group: makeGroup('member') });
    await renderPath(WITH_CODE);
    expect(await screen.findByRole('heading', { level: 2, name: 'DSA Club' })).toBeInTheDocument();
    await waitFor(() => expectPath(PATH));
    expect(posts()).toHaveLength(0);
    expect(calls(app, 'GET', at)).toHaveLength(1);
  });
});

describe('logged out', () => {
  async function signIn(path: string, register: boolean) {
    const user = userEvent.setup();
    app.api.setRoute('POST', '/api/auth/refresh', { status: 401, body: { ok: false, message: 'No session' } });
    const body = { ok: true, accessToken: 'tok', user: fixtureUser };
    app.api.setRoute('POST', '/api/auth/login', { status: 200, body });
    app.api.setRoute('POST', '/api/auth/register', { status: 201, body });
    await renderPath(path);
    await screen.findByRole('button', { name: /Sign in/i });
    if (register) {
      await user.click(screen.getByRole('tab', { name: /Register/i }));
      await user.type(screen.getByPlaceholderText('Alex Rivera'), 'Alex Rivera');
    }
    await user.type(screen.getByPlaceholderText('you@example.com'), 'alex@example.com');
    await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'password123');
    await user.click(screen.getByRole('button', { name: register ? /Create Account/i : /Sign in/i }));
  }

  it.each([
    ['login', false],
    ['register, without onboarding', true],
  ])('keeps the code through %s', async (_name, register) => {
    asGuest();
    await signIn(WITH_CODE, register);
    expect(await screen.findByRole('button', { name: 'Join group' })).toBeInTheDocument();
    expectPath(WITH_CODE);
    expect(screen.queryByText('What do you study?')).not.toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });
});

describe('the code stays a secret', () => {
  it('is in no storage, no console call and no visible text', async () => {
    const user = userEvent.setup();
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level),
    );
    const stored = vi.spyOn(Storage.prototype, 'setItem');
    asGuest();
    app.api.setRoute('POST', `${at}/join`, refuse(500, 'INTERNAL'));
    await renderPath(WITH_CODE);
    await user.click(await screen.findByRole('button', { name: 'Join group' }));
    await screen.findByRole('alert');
    for (const spy of spies) {
      expect(spy.mock.calls.flat().join(' ')).not.toContain(CODE);
    }
    expect(JSON.stringify(stored.mock.calls)).not.toContain(CODE);
    expect(JSON.stringify(window.localStorage) + JSON.stringify(window.sessionStorage)).not.toContain(CODE);
    expect(document.body.textContent).not.toContain(CODE);
  });
});

