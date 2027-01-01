import { fireEvent, render, screen, within } from '@testing-library/react';
import type { AuthUser } from '@nexus/contracts';
import { describe, expect, it, vi } from 'vitest';
import Topbar from '../../src/components/layout/Topbar';
import { fixtureUser } from '../helpers/fixtures';

function makeUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    ...fixtureUser,
    ...overrides,
  };
}

describe('Spec 080 — TopbarAvatar transition recovery regression', () => {
  it('clears prior failure state on URL transition A failed -> B healthy -> A now healthy and ignores stale errors from first A', () => {
    const urlA = 'https://cdn.example.com/alice-v1.png';
    const urlB = 'https://cdn.example.com/alice-v2.png';
    const baseUser = makeUser({
      id: 'user-a',
      displayName: 'Alice Tran',
      username: 'alice_wave4',
      avatarUrl: urlA,
    });

    const { rerender } = render(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={baseUser}
        onLogout={vi.fn()}
      />,
    );

    const avatarWrap = screen.getByRole('banner').querySelector<HTMLElement>('[data-slot="topbar-avatar"]')!;

    // 1. URL A fails -> local initials fallback
    const firstImgA = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    expect(firstImgA.tagName).toBe('IMG');
    fireEvent.error(firstImgA);
    expect(avatarWrap.querySelector('img')).toBeNull();
    expect(within(avatarWrap).getByRole('img', { name: 'Account avatar' })).toHaveTextContent('AT');

    // 2. Transition to URL B (healthy) -> renders fresh <img> for B
    rerender(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={{ ...baseUser, avatarUrl: urlB }}
        onLogout={vi.fn()}
      />,
    );
    const imgB = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    expect(imgB.tagName).toBe('IMG');
    expect(imgB).toHaveAttribute('src', urlB);
    fireEvent.load(imgB);

    // Stale error from first A while on B must be ignored
    fireEvent.error(firstImgA);
    expect(avatarWrap.querySelector('img')).toBe(imgB);

    // 3. Transition back to URL A (now healthy) -> must retry with a fresh <img>, NOT stay stuck in failed state
    rerender(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={{ ...baseUser, avatarUrl: urlA }}
        onLogout={vi.fn()}
      />,
    );
    const recoveredImgA = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    expect(recoveredImgA.tagName).toBe('IMG');
    expect(recoveredImgA).toHaveAttribute('src', urlA);
    expect(recoveredImgA).not.toBe(firstImgA);
    fireEvent.load(recoveredImgA);

    // Stale error from first A or from B must NOT clobber the recovered A image
    fireEvent.error(firstImgA);
    fireEvent.error(imgB);
    expect(avatarWrap.querySelector('img')).toBe(recoveredImgA);
  });

  it('clears prior failure state on account transition A failed -> B healthy -> A now healthy and ignores stale errors', () => {
    const userA = makeUser({
      id: 'user-a',
      displayName: 'Alice Tran',
      username: 'alice_wave4',
      avatarUrl: 'https://cdn.example.com/alice.png',
    });
    const userB = makeUser({
      id: 'user-b',
      displayName: 'Bob Rivera',
      username: 'bob_wave4',
      avatarUrl: 'https://cdn.example.com/bob.png',
    });

    const { rerender } = render(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={userA}
        onLogout={vi.fn()}
      />,
    );

    const avatarWrap = screen.getByRole('banner').querySelector<HTMLElement>('[data-slot="topbar-avatar"]')!;

    // 1. Account A fails -> AT initials
    const firstImgA = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    fireEvent.error(firstImgA);
    expect(avatarWrap.querySelector('img')).toBeNull();
    expect(within(avatarWrap).getByRole('img', { name: 'Account avatar' })).toHaveTextContent('AT');

    // 2. Switch to Account B (healthy)
    rerender(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={userB}
        onLogout={vi.fn()}
      />,
    );
    const imgB = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    expect(imgB.tagName).toBe('IMG');
    expect(imgB).toHaveAttribute('src', userB.avatarUrl);
    fireEvent.load(imgB);

    // 3. Switch back to Account A (now healthy) -> must clear old failure and render fresh <img>
    rerender(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={userA}
        onLogout={vi.fn()}
      />,
    );
    const recoveredImgA = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    expect(recoveredImgA.tagName).toBe('IMG');
    expect(recoveredImgA).toHaveAttribute('src', userA.avatarUrl);
    expect(recoveredImgA).not.toBe(firstImgA);

    // Stale error from first Account A attempt must be ignored
    fireEvent.error(firstImgA);
    expect(avatarWrap.querySelector('img')).toBe(recoveredImgA);
  });

  it('clears failure state when transitioning through null user or blank avatarUrl back to A', () => {
    const userA = makeUser({
      id: 'user-a',
      displayName: 'Alice Tran',
      username: 'alice_wave4',
      avatarUrl: 'https://cdn.example.com/alice.png',
    });

    const { rerender } = render(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={userA}
        onLogout={vi.fn()}
      />,
    );

    const avatarWrap = screen.getByRole('banner').querySelector<HTMLElement>('[data-slot="topbar-avatar"]')!;

    // 1. Fail A
    const firstImgA = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    fireEvent.error(firstImgA);
    expect(avatarWrap.querySelector('img')).toBeNull();

    // 2. Log out (currentUser = null) -> neutral fallback
    rerender(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={null}
        onLogout={vi.fn()}
      />,
    );
    expect(within(avatarWrap).getByRole('img', { name: 'Account avatar' })).toHaveAttribute(
      'data-fallback-kind',
      'neutral',
    );

    // 3. Log back in as A (now healthy) -> retries fresh <img>
    rerender(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={userA}
        onLogout={vi.fn()}
      />,
    );
    const recoveredImgA = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    expect(recoveredImgA.tagName).toBe('IMG');
    expect(recoveredImgA).toHaveAttribute('src', userA.avatarUrl);
    fireEvent.error(firstImgA);
    expect(avatarWrap.querySelector('img')).toBe(recoveredImgA);
  });
});
