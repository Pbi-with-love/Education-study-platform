import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import { BOARD_Q1_ID, makeBoardDetail, makeBoardQuestion } from '../helpers/board';
import { installFetchStub } from '../helpers/fetch-stub';
import { makeSocialProfile, socialMaya } from '../helpers/social';

describe('Spec 047: Community navigation and board routes', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    stub = installAppStub();
    stub.setRoute('GET', `/api/board/questions/${BOARD_Q1_ID}`, {
      status: 200,
      body: makeBoardDetail(makeBoardQuestion()),
    });
    stub.setRoute('GET', `/api/social/people/${socialMaya.userId}`, {
      status: 200,
      body: makeSocialProfile(),
    });
  });

  afterEach(() => {
    cleanup();
    stub.restore();
    vi.restoreAllMocks();
    window.history.pushState(null, '', '/');
  });

  it('renames Sidebar entry to Community (9 entries), marks it current on /people* and /board*', async () => {
    const user = userEvent.setup();
    renderAt('/explore');

    const rail = await screen.findByRole('navigation', { name: 'Primary navigation' });
    const communityBtn = within(rail).getByRole('button', { name: 'Community' });
    expect(within(rail).queryByRole('button', { name: 'People' })).not.toBeInTheDocument();

    // 9 entries excluding logo mark: Explore, Dashboard, Profile, Study Room, Groups, Notes, Community, Settings, Log out
    const buttons = within(rail)
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-label') !== 'Go to Landing');
    expect(buttons).toHaveLength(9);

    await user.click(communityBtn);
    expect(window.location.pathname).toBe('/people');
    expect(communityBtn).toHaveAttribute('aria-current', 'page');

    const commNav = await screen.findByRole('navigation', { name: 'Community' });
    expect(within(commNav).getByRole('link', { name: 'Posts' })).toHaveAttribute('href', '/posts');
    const peopleLink = within(commNav).getByRole('link', { name: 'People' });
    const boardLink = within(commNav).getByRole('link', { name: 'Board' });
    expect(peopleLink).toHaveAttribute('aria-current', 'page');
    expect(boardLink).not.toHaveAttribute('aria-current');

    await user.click(boardLink);
    expect(window.location.pathname).toBe('/board');
    expect(communityBtn).toHaveAttribute('aria-current', 'page');
    const boardNav = await screen.findByRole('navigation', { name: 'Community' });
    expect(within(boardNav).getByRole('link', { name: 'Board' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(boardNav).getByRole('link', { name: 'People' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('shows Community nav on /board/mine, and omits it on /people/:userId and /board/:id', async () => {
    renderAt('/board/mine');
    const mineNav = await screen.findByRole('navigation', { name: 'Community' });
    expect(within(mineNav).getByRole('link', { name: 'Board' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    cleanup();

    renderAt(`/people/${socialMaya.userId}`);
    await screen.findByRole('heading', { level: 2, name: socialMaya.displayName });
    expect(screen.queryByRole('navigation', { name: 'Community' })).not.toBeInTheDocument();
    const railOnPerson = screen.getByRole('navigation', { name: 'Primary navigation' });
    expect(within(railOnPerson).getByRole('button', { name: 'Community' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    cleanup();

    renderAt(`/board/${BOARD_Q1_ID}`);
    await screen.findByRole('navigation', { name: 'Primary navigation' });
    expect(screen.queryByRole('navigation', { name: 'Community' })).not.toBeInTheDocument();
    const railOnQuestion = screen.getByRole('navigation', { name: 'Primary navigation' });
    expect(within(railOnQuestion).getByRole('button', { name: 'Community' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('guards /board, /board/mine, and /board/:id when logged out', async () => {
    for (const path of ['/board', '/board/mine', `/board/${BOARD_Q1_ID}`]) {
      cleanup();
      setAccessToken(null);
      installFetchStub({
        'POST /api/auth/refresh': { status: 401, body: { ok: false, code: 'UNAUTHENTICATED' } },
      });
      renderAt(path);
      await screen.findByRole('heading', { name: /welcome back|sign in|log in/i });
      expect(window.location.pathname).toBe('/login');
    }
  });
});
