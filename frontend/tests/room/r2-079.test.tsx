import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import {
  fixtureLastSession,
  fixtureLobby,
  fixtureOnboardingPending,
  fixtureOnboardingWithTopics,
  fixturePublicRoom,
} from '../helpers/fixtures';

interface MatchMediaController {
  setMobile: (matches: boolean) => void;
  restore: () => void;
}

function installMatchMedia(initialMobile: boolean): MatchMediaController {
  const original = window.matchMedia;
  let mobile = initialMobile;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();

  const mock = vi.fn((query: string): MediaQueryList => {
    const isMobileQuery = query.includes('max-width: 639px') || query.includes('max-width:639px');
    const matches = isMobileQuery ? mobile : false;
    return {
      matches,
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        if (typeof listener === 'function') {
          listeners.add(listener as (event: MediaQueryListEvent) => void);
        }
      },
      removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        if (typeof listener === 'function') {
          listeners.delete(listener as (event: MediaQueryListEvent) => void);
        }
      },
      addListener: (listener: (event: MediaQueryListEvent) => void) => {
        listeners.add(listener);
      },
      removeListener: (listener: (event: MediaQueryListEvent) => void) => {
        listeners.delete(listener);
      },
      dispatchEvent: () => true,
    };
  });

  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: mock,
  });

  return {
    setMobile(next: boolean) {
      mobile = next;
      const event = { matches: next, media: '(max-width: 639px)' } as MediaQueryListEvent;
      for (const listener of listeners) {
        listener(event);
      }
    },
    restore() {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: original,
      });
    },
  };
}

describe('Spec 079: Mobile discovery, filter disclosure and compact Explore cards', () => {
  let stub: ReturnType<typeof installAppStub>;
  let media: MatchMediaController | null = null;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    stub = installAppStub();
  });

  afterEach(() => {
    vi.useRealTimers();
    media?.restore();
    media = null;
    setAccessToken(null);
    stub.restore();
  });

  it('collapses secondary filters behind a keyboard-accessible mobile disclosure while keeping search and Quick study directly accessible', async () => {
    media = installMatchMedia(true);
    const user = userEvent.setup();

    stub.setRoute('GET', '/api/users/onboarding', {
      status: 200,
      body: fixtureOnboardingPending,
    });
    stub.setRoute('GET', '/api/users/last-session', {
      status: 200,
      body: {
        ok: true,
        room: {
          ...fixtureLastSession.room!,
          title: 'Distributed Systems Reading Room',
          topic: 'Algorithms',
          hostName: 'Dan Patel',
          participantCount: 0,
          state: 'open',
          join: { allowed: true },
        },
      },
    });
    stub.setRoute('GET', '/api/rooms', {
      status: 200,
      body: {
        ...fixtureLobby,
        publicRooms: [
          {
            ...fixturePublicRoom,
            id: 'room-lofi',
            slug: 'lo-fi-calculus-cafe',
            title: 'Lo-Fi Calculus Café',
          },
        ],
      },
    });
    stub.setRoute('GET', '/api/rooms?*', {
      status: 200,
      body: {
        ...fixtureLobby,
        publicRooms: [
          {
            ...fixturePublicRoom,
            id: 'room-lofi',
            slug: 'lo-fi-calculus-cafe',
            title: 'Lo-Fi Calculus Café',
          },
        ],
      },
    });

    renderAt('/explore');
    await screen.findByRole('heading', { name: 'Study rooms' });

    // Original order preserved: Rejoin -> Onboarding -> Study rooms
    const rejoinSection = screen.getByRole('region', { name: 'Rejoin' });
    const onboardingSection = screen.getByRole('region', { name: 'Study preferences' });
    const roomsHeading = screen.getByRole('heading', { name: 'Study rooms' });

    expect(
      rejoinSection.compareDocumentPosition(onboardingSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      onboardingSection.compareDocumentPosition(roomsHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Both Rejoin and Onboarding actions remain intact
    expect(within(rejoinSection).getByRole('button', { name: 'Rejoin' })).toBeInTheDocument();
    expect(within(rejoinSection)).toBeDefined();
    expect(rejoinSection).toHaveTextContent('Distributed Systems Reading Room');
    expect(rejoinSection).toHaveTextContent('Algorithms');
    expect(rejoinSection).toHaveTextContent('Dan Patel');
    expect(rejoinSection).toHaveTextContent('0 people online');
    expect(within(onboardingSection).getByRole('button', { name: 'Choose topics' })).toBeInTheDocument();
    expect(within(onboardingSection).getByRole('button', { name: 'Skip' })).toBeInTheDocument();

    // Search and Quick study are directly accessible
    expect(screen.getByRole('button', { name: /Quick study/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Search rooms' })).toBeInTheDocument();

    // Secondary filters are collapsed behind a keyboard-accessible disclosure
    const filtersToggle = screen.getByRole('button', { name: /^Filters/i });
    expect(filtersToggle).toHaveAttribute('aria-expanded', 'false');
    const controlsId = filtersToggle.getAttribute('aria-controls');
    expect(controlsId).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Topic' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Level' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'State' })).not.toBeInTheDocument();

    // Keyboard open reveals Topic, Level, State (no Sort when onboarding has no topics)
    filtersToggle.focus();
    await user.keyboard('{Enter}');
    expect(filtersToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('combobox', { name: 'Topic' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Level' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'State' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Sort' })).not.toBeInTheDocument();

    // Selecting filters updates active count and shows Clear filters
    await user.click(screen.getByRole('combobox', { name: 'Level' }));
    await user.click(await screen.findByRole('option', { name: 'Beginner' }));
    await waitFor(() => expect(window.location.search).toContain('level=beginner'));
    expect(filtersToggle).toHaveTextContent(/1/);
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();

    // Keyboard collapse hides secondary filters while keeping active count and Clear action
    filtersToggle.focus();
    await user.keyboard(' ');
    expect(filtersToggle).toHaveAttribute('aria-expanded', 'false');
    expect(filtersToggle).toHaveTextContent(/1/);
    expect(screen.queryByRole('combobox', { name: 'Level' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });

  it('preserves unknown topics, sort eligibility, active count, Clear filters and running Quick study timer across edits and breakpoint changes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    media = installMatchMedia(true);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    stub.setRoute('GET', '/api/users/onboarding', {
      status: 200,
      body: fixtureOnboardingWithTopics,
    });

    renderAt('/explore?topic=mystery-quantum&level=advanced&sort=popular');
    await screen.findByRole('heading', { name: 'Study rooms' });

    const filtersToggle = screen.getByRole('button', { name: /^Filters/i });
    expect(filtersToggle).toHaveAttribute('aria-expanded', 'false');
    expect(filtersToggle).toHaveTextContent(/2/);

    // Start Quick study timer and collapse dialog
    const quickStudyBtn = screen.getByRole('button', { name: /Quick study/i });
    await user.click(quickStudyBtn);
    const dialog = screen.getByRole('dialog', { name: /Quick study/i });
    await user.click(within(dialog).getByRole('button', { name: /^Start$/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(quickStudyBtn).toHaveTextContent(/24:5[0-7]/);

    // Open mobile disclosure -> unknown topic and Sort are preserved
    await user.click(filtersToggle);
    expect(filtersToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('combobox', { name: 'Topic' })).toHaveTextContent('mystery-quantum');
    expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveTextContent('Most people');

    // Resize to desktop -> controls inline, no disclosure button, unknown topic & timer preserved
    act(() => {
      media!.setMobile(false);
    });
    expect(screen.queryByRole('button', { name: /^Filters/i })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Topic' })).toHaveTextContent('mystery-quantum');
    expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveTextContent('Most people');
    expect(screen.getByRole('button', { name: /Quick study/i })).toHaveTextContent(/24:5/);

    // Resize back to mobile -> Clear filters clears topic/level while preserving sort=popular and timer
    act(() => {
      media!.setMobile(true);
    });
    const clearBtn = screen.getByRole('button', { name: 'Clear filters' });
    await user.click(clearBtn);
    await waitFor(() => expect(window.location.search).toBe('?sort=popular'));
    expect(screen.getByRole('button', { name: /^Filters/i })).not.toHaveTextContent(/[1-9]/);
    expect(screen.getByRole('button', { name: /Quick study/i })).toHaveTextContent(/24:/);
  });

  it('keeps desktop filter controls inline without a mobile disclosure button', async () => {
    media = installMatchMedia(false);
    renderAt('/explore');
    await screen.findByRole('heading', { name: 'Study rooms' });

    expect(screen.queryByRole('button', { name: /^Filters/i })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Topic' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Level' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'State' })).toBeInTheDocument();
  });
});
