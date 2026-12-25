import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import type { Note } from '@nexus/contracts';
import { setAccessToken } from '../../src/lib/http';
import { disconnectSocket } from '../../src/lib/socket';
import { GROUP_ID, installGroupsApp, ok, refuse, renderPath } from '../helpers/groups-app';

function makeGroupNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'gnote-1',
    body: 'Use two pointers for sorted arrays.',
    saidAt: '2026-12-20T10:00:00.000Z',
    createdAt: '2026-12-20T10:05:00.000Z',
    contributor: {
      userId: 'user-sam',
      displayName: 'Sam Lee',
      avatarUrl: null,
    },
    pinnedBy: {
      userId: 'user-maya',
      username: 'maya',
      displayName: 'Maya Chen',
      avatarUrl: null,
    },
    question: null,
    group: { id: GROUP_ID, name: 'DSA Club' },
    share: 'group',
    publicStatus: 'none',
    post: null,
    ...overrides,
  };
}

describe('Group Notes tab (Spec 041)', () => {
  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    setAccessToken(null);
    disconnectSocket();
  });

  it('shows empty state when no shared notes exist and switches via ?tab=notes', async () => {
    const user = userEvent.setup();
    const app = installGroupsApp();
    app.api.setRoute('GET', `/api/groups/${GROUP_ID}/notes`, ok({ notes: [], hasMore: false }));

    try {
      await renderPath(`/groups/${GROUP_ID}`);
      await screen.findByRole('heading', { level: 2, name: 'DSA Club' });

      await user.click(screen.getByRole('tab', { name: 'Notes' }));
      expect(window.location.search).toContain('tab=notes');
      expect(
        await screen.findByText(
          'No shared notes yet. Pin a message from this chat and share it with the group.',
        ),
      ).toBeInTheDocument();
    } finally {
      cleanup();
      app.api.restore();
    }
  });

  it('renders shared notes with contributor and who pinned each, and reloads on group:message:deleted', async () => {
    const app = installGroupsApp();
    let notes: Note[] = [makeGroupNote()];
    app.api.setRoute('GET', `/api/groups/${GROUP_ID}/notes`, () =>
      ok({ notes, hasMore: false }),
    );

    try {
      await renderPath(`/groups/${GROUP_ID}?tab=notes`);
      expect(await screen.findByText('Use two pointers for sorted arrays.')).toBeInTheDocument();
      // The member list beside the notes links the same names: look inside the note.
      const note = within(screen.getByText('Use two pointers for sorted arrays.').closest('article')!);
      expect(note.getByRole('link', { name: 'Sam Lee' }).closest('p')).toHaveTextContent(
        /Sam Lee said this on/i,
      );
      expect(note.getByRole('link', { name: 'Maya Chen' }).closest('p')).toHaveTextContent(
        'Pinned by Maya Chen',
      );

      // Deletion event invalidates and removes the note
      notes = [];
      await act(async () => {
        pool.live.trigger('group:message:deleted', {
          groupId: GROUP_ID,
          messageId: 'gmsg-deleted-1',
        });
      });

      await waitFor(() => {
        expect(screen.queryByText('Use two pointers for sorted arrays.')).not.toBeInTheDocument();
      });
      expect(
        await screen.findByText(
          'No shared notes yet. Pin a message from this chat and share it with the group.',
        ),
      ).toBeInTheDocument();
    } finally {
      cleanup();
      app.api.restore();
    }
  });

  it('redirects away cleanly if the user left the group while viewing group notes', async () => {
    const app = installGroupsApp();
    app.api.setRoute('GET', `/api/groups/${GROUP_ID}/notes`, ok({ notes: [makeGroupNote()], hasMore: false }));

    try {
      await renderPath(`/groups/${GROUP_ID}?tab=notes`);
      expect(await screen.findByText('Use two pointers for sorted arrays.')).toBeInTheDocument();

      // Simulate removal/leaving: group endpoint returns 404 and group:changed fires
      app.api.setRoute('GET', `/api/groups/${GROUP_ID}`, refuse(404, 'GROUP_NOT_FOUND'));
      app.api.setRoute('GET', `/api/groups/${GROUP_ID}/preview`, refuse(404, 'GROUP_NOT_FOUND'));
      await act(async () => {
        pool.live.trigger('group:changed', { groupId: GROUP_ID });
      });

      await waitFor(() => {
        expect(window.location.pathname).toBe('/groups');
      });
    } finally {
      cleanup();
      app.api.restore();
    }
  });
});
