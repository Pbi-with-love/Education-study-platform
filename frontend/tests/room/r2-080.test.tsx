import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AuthUser } from '@nexus/contracts';
import type { ScreenId } from '../../src/types/ui';
import { describe, expect, it, vi } from 'vitest';
import Topbar from '../../src/components/layout/Topbar';
import { fixtureUser } from '../helpers/fixtures';

function makeUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    ...fixtureUser,
    ...overrides,
  };
}

function renderTopbar(
  overrides: {
    currentUser?: AuthUser | null;
    onLogout?: () => void;
    setScreen?: (screen: ScreenId) => void;
    onSearch?: (query: string) => void;
    searchQuery?: string;
  } = {},
) {
  const onLogout = overrides.onLogout ?? vi.fn();
  const setScreen = overrides.setScreen ?? vi.fn();
  const onSearch = overrides.onSearch ?? vi.fn();

  const view = render(
    <Topbar
      title="Network Explorer"
      currentScreen="explore"
      setScreen={setScreen}
      currentUser={overrides.currentUser === undefined ? makeUser() : overrides.currentUser}
      onLogout={onLogout}
      searchQuery={overrides.searchQuery ?? ''}
      onSearch={onSearch}
    />,
  );

  return { ...view, onLogout, setScreen, onSearch };
}

describe('Spec 080 — Topbar avatar local fallback', () => {
  it('preserves healthy image rendering, dimensions, accessible name without duplicating nearby text, and account actions', async () => {
    const user = userEvent.setup();
    const { onLogout, setScreen, onSearch } = renderTopbar({
      currentUser: makeUser({
        displayName: 'Alice Tran',
        username: 'alice_wave4',
        avatarUrl: 'https://cdn.example.com/alice.png',
      }),
    });

    const header = screen.getByRole('banner');
    const avatarWrap = header.querySelector<HTMLElement>('[data-slot="topbar-avatar"]');
    expect(avatarWrap).not.toBeNull();
    expect(avatarWrap).toHaveClass('size-10', 'rounded-full', 'shrink-0');

    const img = within(avatarWrap!).getByRole('img', { name: 'Account avatar' });
    expect(img).toHaveAttribute('src', 'https://cdn.example.com/alice.png');
    expect(img).toHaveClass('size-full', 'object-cover');

    // Nearby account text is rendered once and not duplicated by the avatar accessible name
    expect(screen.getAllByText('Alice Tran')).toHaveLength(1);
    expect(screen.getAllByText('@alice_wave4')).toHaveLength(1);

    // Account & navigation actions remain intact
    await user.click(screen.getByRole('button', { name: 'Logout' }));
    expect(onLogout).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Go to Landing' }));
    expect(setScreen).toHaveBeenCalledWith('landing');

    await user.type(screen.getByPlaceholderText('Search topics or rooms...'), 'algo');
    expect(onSearch).toHaveBeenCalled();
  });

  it('replaces a failed image with local initials, removes the broken img, and uses no external fallback', () => {
    renderTopbar({
      currentUser: makeUser({
        displayName: 'Alice Tran',
        username: 'alice_wave4',
        avatarUrl: 'https://cdn.example.com/broken-alice.png',
      }),
    });

    const header = screen.getByRole('banner');
    const avatarWrap = header.querySelector<HTMLElement>('[data-slot="topbar-avatar"]')!;
    const img = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    expect(img.tagName).toBe('IMG');

    fireEvent.error(img);

    // Broken image is unmounted; no clipped alt text or external fallback URL
    expect(avatarWrap.querySelector('img')).toBeNull();
    expect(header.innerHTML).not.toContain('dicebear.com');

    const fallback = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    expect(fallback).toHaveAttribute('data-fallback-kind', 'initials');
    expect(fallback).toHaveTextContent('AT');

    // Visual initials are aria-hidden so screen readers do not duplicate nearby name
    const visualText = within(fallback).getByText('AT');
    expect(visualText).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders immediate local fallback for null, empty, or whitespace avatarUrl without creating an external img request', () => {
    const { rerender } = renderTopbar({
      currentUser: makeUser({
        displayName: 'Alice Tran',
        username: 'alice_wave4',
        avatarUrl: null,
      }),
    });

    const header = screen.getByRole('banner');
    const avatarWrap = header.querySelector<HTMLElement>('[data-slot="topbar-avatar"]')!;
    expect(avatarWrap.querySelector('img')).toBeNull();
    expect(header.innerHTML).not.toContain('dicebear.com');
    expect(within(avatarWrap).getByRole('img', { name: 'Account avatar' })).toHaveTextContent('AT');

    for (const blankUrl of ['', '   ']) {
      rerender(
        <Topbar
          title="Network Explorer"
          currentScreen="explore"
          setScreen={vi.fn()}
          currentUser={makeUser({
            displayName: 'Alice Tran',
            username: 'alice_wave4',
            avatarUrl: blankUrl,
          })}
          onLogout={vi.fn()}
        />,
      );
      expect(avatarWrap.querySelector('img')).toBeNull();
      expect(within(avatarWrap).getByRole('img', { name: 'Account avatar' })).toHaveTextContent('AT');
    }
  });

  it('falls back from displayName to username and then to a neutral fallback for blank names or null user', () => {
    const { rerender } = renderTopbar({
      currentUser: makeUser({
        displayName: '   ',
        username: '@bob_rivera',
        avatarUrl: null,
      }),
    });

    const avatarWrap = screen.getByRole('banner').querySelector<HTMLElement>('[data-slot="topbar-avatar"]')!;
    let fallback = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    expect(fallback).toHaveAttribute('data-fallback-kind', 'initials');
    expect(fallback).toHaveTextContent('B');

    // Blank displayName and blank username -> neutral fallback (no initials text, icon is aria-hidden)
    rerender(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={makeUser({
          displayName: '   ',
          username: '   ',
          avatarUrl: null,
        })}
        onLogout={vi.fn()}
      />,
    );
    fallback = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    expect(fallback).toHaveAttribute('data-fallback-kind', 'neutral');
    expect(fallback.querySelector('svg')).not.toBeNull();
    expect(fallback.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(fallback.textContent?.trim()).toBe('');

    // Null currentUser -> neutral fallback without external dicebear request
    rerender(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={null}
        onLogout={vi.fn()}
      />,
    );
    expect(avatarWrap.querySelector('img')).toBeNull();
    fallback = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    expect(fallback).toHaveAttribute('data-fallback-kind', 'neutral');
  });

  it('handles non-Latin names and very long names cleanly within two characters', () => {
    const cases: Array<{ displayName: string; expected: string }> = [
      { displayName: 'Nguyễn Thị Minh Anh', expected: 'NT' },
      { displayName: '山田 太郎', expected: '山太' },
      { displayName: '山田太郎', expected: '山' },
      { displayName: 'محمد علي', expected: 'مع' },
      { displayName: 'Алиса Иванова', expected: 'АИ' },
      { displayName: 'Åsa Öberg', expected: 'ÅÖ' },
      { displayName: 'Alexandria Bartholomew Constantinopolous-Richardson', expected: 'AB' },
    ];

    const { rerender } = renderTopbar({
      currentUser: makeUser({ displayName: cases[0].displayName, avatarUrl: null }),
    });
    const avatarWrap = screen.getByRole('banner').querySelector<HTMLElement>('[data-slot="topbar-avatar"]')!;

    for (const c of cases) {
      rerender(
        <Topbar
          title="Network Explorer"
          currentScreen="explore"
          setScreen={vi.fn()}
          currentUser={makeUser({ displayName: c.displayName, avatarUrl: null })}
          onLogout={vi.fn()}
        />,
      );
      const fallback = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
      expect(fallback).toHaveAttribute('data-fallback-kind', 'initials');
      expect(fallback).toHaveTextContent(c.expected);
    }
  });

  it('resets on URL or account change, remounts img to prevent stale imagery, and ignores stale errors', () => {
    const userA = makeUser({
      id: 'user-a',
      displayName: 'Alice Tran',
      username: 'alice_wave4',
      avatarUrl: 'https://cdn.example.com/a-broken.png',
    });

    const { rerender } = renderTopbar({ currentUser: userA });
    const avatarWrap = screen.getByRole('banner').querySelector<HTMLElement>('[data-slot="topbar-avatar"]')!;

    // 1. Fail User A's image
    const imgA = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    fireEvent.error(imgA);
    expect(within(avatarWrap).getByRole('img', { name: 'Account avatar' })).toHaveTextContent('AT');

    // 2. Recover when User A's URL changes
    rerender(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={{ ...userA, avatarUrl: 'https://cdn.example.com/a-ok.png' }}
        onLogout={vi.fn()}
      />,
    );
    const imgARecovered = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    expect(imgARecovered.tagName).toBe('IMG');
    expect(imgARecovered).toHaveAttribute('src', 'https://cdn.example.com/a-ok.png');

    // Stale error from previous image element does not clobber the recovered image
    fireEvent.error(imgA);
    expect(avatarWrap.querySelector('img')).toBe(imgARecovered);

    // 3. Switch to User B with a different URL -> fresh img element, never previous user's img or initials
    const userB = makeUser({
      id: 'user-b',
      displayName: 'Bob Rivera',
      username: 'bob_wave4',
      avatarUrl: 'https://cdn.example.com/b-broken.png',
    });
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
    expect(imgB).not.toBe(imgARecovered);
    expect(imgB).toHaveAttribute('src', 'https://cdn.example.com/b-broken.png');

    // Stale error from User A's recovered image is ignored
    fireEvent.error(imgARecovered);
    expect(avatarWrap.querySelector('img')).toBe(imgB);

    // Failing User B's image shows User B's initials, never User A's
    fireEvent.error(imgB);
    const fallbackB = within(avatarWrap).getByRole('img', { name: 'Account avatar' });
    expect(fallbackB).toHaveTextContent('BR');
    expect(fallbackB).not.toHaveTextContent('AT');

    // 4. Switch to User C with null avatarUrl -> immediate User C initials
    rerender(
      <Topbar
        title="Network Explorer"
        currentScreen="explore"
        setScreen={vi.fn()}
        currentUser={makeUser({
          id: 'user-c',
          displayName: 'Cara Lim',
          username: 'caralim',
          avatarUrl: null,
        })}
        onLogout={vi.fn()}
      />,
    );
    expect(avatarWrap.querySelector('img')).toBeNull();
    expect(within(avatarWrap).getByRole('img', { name: 'Account avatar' })).toHaveTextContent('CL');
  });
});
