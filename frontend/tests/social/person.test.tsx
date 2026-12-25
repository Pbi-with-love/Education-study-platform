import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SocialProfile } from '@nexus/contracts';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import { makeSocialProfile, socialMaya } from '../helpers/social';

const PERSON = `/api/social/people/${socialMaya.userId}`;
const FOLLOWING = `/api/social/following/${socialMaya.userId}`;
const FOLLOWERS = `/api/social/followers/${socialMaya.userId}`;
const REMOVED = `/api/social/removed/${socialMaya.userId}`;
const MAYA = socialMaya.displayName;
const CANNOT = "You can't follow this person right now.";
const WARNING = `${MAYA} can't follow you until you allow it again, and no longer gets what you share in their feed. They are not told. Public notes and posts stay readable for everyone.`;
const ok = { status: 200, body: { ok: true } };
const refuse = (status: number, code: string) => ({
  status,
  body: { ok: false, code, message: 'Raw server text' },
});

describe('Spec 046: the page of one person', () => {
  let stub: ReturnType<typeof installAppStub>;
  let profile: Partial<SocialProfile>;

  beforeEach(() => {
    stub = installAppStub();
    profile = {};
    stub.setRoute('GET', PERSON, () => ({ status: 200, body: makeSocialProfile(profile) }));
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
    vi.restoreAllMocks();
  });

  const count = (method: string, path: string) =>
    stub.calls.filter((c) => c.method === method && c.path === path).length;

  async function open(userId: string = socialMaya.userId) {
    const view = renderAt(`/people/${userId}`);
    await screen.findByRole('main');
    return view;
  }

  const name = () => screen.findByRole('heading', { name: MAYA });
  const openMenu = async (user: ReturnType<typeof userEvent.setup>) =>
    user.click(await screen.findByRole('button', { name: `Actions for ${MAYA}` }));

  it('shows name, username, Follows you and both counts', async () => {
    profile = { followsMe: true, counts: { followers: 4, following: 2 } };
    await open();
    expect(await name()).toHaveAttribute('title', MAYA);
    expect(screen.getByText(`@${socialMaya.username}`)).toBeInTheDocument();
    expect(screen.getByText('Follows you')).toBeInTheDocument();
    expect(screen.getByText('4 followers')).toBeInTheDocument();
    expect(screen.getByText('2 following')).toBeInTheDocument();
  });

  it('leaves no trace of counts that are null', async () => {
    profile = { counts: null };
    await open();
    await name();
    const main = screen.getByRole('main');
    expect(main.textContent).not.toMatch(/\d+ followers?/);
    expect(main.textContent).not.toMatch(/\d+ following/);
    expect(screen.queryByText('Follows you')).not.toBeInTheDocument();
  });

  it('is the same HTML for someone who removed me and someone who shares nothing', async () => {
    const html = async (answer: object) => {
      stub.setRoute('GET', PERSON, { status: 200, body: { ok: true, profile: answer } });
      const view = await open();
      await name();
      const content = screen.getByRole('main').innerHTML.replace(/radix-[^"]+|_r_[^"]+/g, 'id')
        // The page fade of the shell is at whatever step the moment finds it.
        .replace(/ style="opacity: [^"]*"/g, '');
      view.unmount();
      return content;
    };
    // The server answers both alike (policy.ts). The extra fields stand for a server that would
    // tell them apart: the page must not show it.
    const hidden = makeSocialProfile({ canFollow: false, counts: null }).profile;
    const removedMe = await html({ ...hidden, removedMe: true });
    const sharesNothing = await html({ ...hidden, sharesNothing: true });
    expect(removedMe).toContain('follow this person right now.');
    expect(removedMe).toBe(sharesNothing);
    // And the comparison does see a difference where there is one.
    expect(await html(makeSocialProfile().profile)).not.toBe(removedMe);
  });

  it('shows the own page with the copy and settings actions and no menu', async () => {
    profile = { isMe: true, canFollow: false };
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await open();
    expect(
      await screen.findByText(
        'This is your page. Everyone with an account can open it. They see your name, username and picture and, while you share something, the two numbers and your desk if you switched it on.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'What I share' })).toHaveAttribute(
      'href',
      '/settings#sharing',
    );
    expect(screen.queryByRole('button', { name: `Actions for ${MAYA}` })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Follow' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(write).toHaveBeenCalledWith(`${window.location.origin}/people/${socialMaya.userId}`);
  });

  it('follows once on two clicks and shows the change after the answer', async () => {
    const user = userEvent.setup();
    let answer!: () => void;
    stub.setRoute('PUT', FOLLOWING, () =>
      new Promise((resolve) => {
        answer = () => {
          profile = { isFollowing: true };
          resolve(ok);
        };
      }),
    );
    await open();
    const follow = await screen.findByRole('button', { name: 'Follow' });
    await user.click(follow);
    await user.click(follow);
    expect(count('PUT', FOLLOWING)).toBe(1);
    expect(screen.queryByText(`You follow ${MAYA}.`)).not.toBeInTheDocument();
    answer();
    expect(await screen.findByText(`You follow ${MAYA}.`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unfollow' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open feed' })).toHaveAttribute(
      'href',
      '/people?tab=feed',
    );
  });

  it('unfollows without a question, and an older load does not bring the old state back', async () => {
    const user = userEvent.setup();
    profile = { isFollowing: true };
    let hold = false;
    let release: (() => void) | null = null;
    stub.setRoute('GET', PERSON, () => {
      const body = makeSocialProfile(profile);
      if (!hold) return { status: 200, body };
      hold = false;
      return new Promise((resolve) => {
        release = () => resolve({ status: 200, body });
      });
    });
    stub.setRoute('DELETE', FOLLOWING, () => {
      profile = {};
      return ok;
    });
    await open();
    await screen.findByText(`You follow ${MAYA}.`);
    hold = true;
    window.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(release).not.toBeNull());
    await user.click(screen.getByRole('button', { name: 'Unfollow' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Follow' })).toBeInTheDocument();
    release!();
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(`You follow ${MAYA}.`)).not.toBeInTheDocument();
  });

  it.each([
    [403, 'CANNOT_FOLLOW', CANNOT],
    [409, 'FOLLOW_LIMIT', 'You follow 500 people, the most possible. Unfollow someone first.'],
    [429, 'RATE_LIMITED', 'You tried to follow many people. Wait 10 minutes and try again.'],
  ])('shows the text for %s %s at the button', async (status, code, text) => {
    const user = userEvent.setup();
    stub.setRoute('PUT', FOLLOWING, () => {
      if (code === 'CANNOT_FOLLOW') profile = { canFollow: false, counts: null };
      return refuse(status, code);
    });
    await open();
    await user.click(await screen.findByRole('button', { name: 'Follow' }));
    expect(await screen.findByText(text)).toBeInTheDocument();
    await waitFor(() => expect(count('GET', PERSON)).toBeGreaterThan(1));
    expect(screen.queryByText('Raw server text')).not.toBeInTheDocument();
    if (code === 'CANNOT_FOLLOW') {
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Follow' })).not.toBeInTheDocument(),
      );
      expect(screen.getAllByText(CANNOT)).toHaveLength(1);
    }
  });

  it('asks before removing a follower, then shows Allow again', async () => {
    const user = userEvent.setup();
    profile = { followsMe: true };
    stub.setRoute('DELETE', FOLLOWERS, () => {
      profile = { isRemoved: true };
      return ok;
    });
    stub.setRoute('DELETE', REMOVED, () => {
      profile = {};
      return ok;
    });
    await open();
    await openMenu(user);
    expect(
      screen.queryByRole('menuitem', { name: "Don't let them follow me" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Remove from my followers' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(WARNING)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(count('DELETE', FOLLOWERS)).toBe(0);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: `Actions for ${MAYA}` })).toHaveFocus(),
    );

    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Remove from my followers' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }),
    );
    expect(await screen.findByText(`You don't let ${MAYA} follow you.`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: `Actions for ${MAYA}` })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Allow again' }));
    await waitFor(() =>
      expect(screen.queryByText(`You don't let ${MAYA} follow you.`)).not.toBeInTheDocument(),
    );
    expect(count('DELETE', REMOVED)).toBe(1);
  });

  it('removes in advance someone who does not follow me', async () => {
    const user = userEvent.setup();
    stub.setRoute('DELETE', FOLLOWERS, () => {
      profile = { isRemoved: true };
      return ok;
    });
    await open();
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: "Don't let them follow me" }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(WARNING)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: "Don't allow" }));
    expect(await screen.findByText(`You don't let ${MAYA} follow you.`)).toBeInTheDocument();
  });

  it.each([
    ['unfollow', 'DELETE', FOLLOWING, { isFollowing: true }],
    ['remove', 'DELETE', FOLLOWERS, {}],
    ['allow', 'DELETE', REMOVED, { isRemoved: true }],
  ] as const)('shows why %s was refused and loads again', async (command, method, path, state) => {
    const user = userEvent.setup();
    profile = state;
    stub.setRoute(method, path, refuse(429, 'RATE_LIMITED'));
    await open();
    await name();
    if (command === 'remove') {
      await openMenu(user);
      await user.click(screen.getByRole('menuitem', { name: "Don't let them follow me" }));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: "Don't allow" }));
    } else {
      const label = command === 'allow' ? 'Allow again' : 'Unfollow';
      await user.click(screen.getByRole('button', { name: label }));
    }
    // A refused remove says it in the dialog and on the page behind it.
    expect((await screen.findAllByText(/Too many tries/)).length).toBeGreaterThan(0);
    await waitFor(() => expect(count('GET', PERSON)).toBeGreaterThan(1));
    expect(screen.queryByText('Raw server text')).not.toBeInTheDocument();
  });

  it.each([
    [404, 'USER_NOT_FOUND'],
    [400, 'INVALID_INPUT'],
  ])('says it could not find the person for %s %s', async (status, code) => {
    stub.setRoute('GET', PERSON, refuse(status, code));
    await open();
    expect(await screen.findByText('We could not find this person.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to People' })).toHaveAttribute('href', '/people');
    expect(screen.queryByText('Raw server text')).not.toBeInTheDocument();
  });

  it('offers a retry after another failure', async () => {
    const user = userEvent.setup();
    let fail = true;
    stub.setRoute('GET', PERSON, () =>
      fail ? refuse(500, 'INTERNAL') : { status: 200, body: makeSocialProfile() },
    );
    await open();
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await name()).toBeInTheDocument();
  });
});
