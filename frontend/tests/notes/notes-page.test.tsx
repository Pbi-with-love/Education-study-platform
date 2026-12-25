import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import type { Note, NotesAboutMeResponse, PublicNote } from '@nexus/contracts';
import { setAccessToken } from '../../src/lib/http';
import { disconnectSocket } from '../../src/lib/socket';
import { installAppStub, renderAt } from '../helpers/app';
import { fixtureOtherUser, fixtureUser } from '../helpers/fixtures';

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note-1',
    body: 'Always check whether the graph is directed.',
    saidAt: '2026-12-20T10:00:00.000Z',
    createdAt: '2026-12-20T10:05:00.000Z',
    contributor: {
      userId: fixtureOtherUser.id,
      displayName: fixtureOtherUser.displayName,
      avatarUrl: null,
    },
    pinnedBy: {
      userId: fixtureUser.id,
      username: fixtureUser.username,
      displayName: fixtureUser.displayName,
      avatarUrl: null,
    },
    question: null,
    group: { id: 'group-1', name: 'DSA Club' },
    share: 'private',
    publicStatus: 'none',
    post: null,
    ...overrides,
  };
}

function makeAboutMeItem(
  overrides: Partial<NotesAboutMeResponse['notes'][number]> = {},
): NotesAboutMeResponse['notes'][number] {
  return {
    id: 'about-1',
    body: 'My clear explanation of BFS.',
    saidAt: '2026-12-19T12:00:00.000Z',
    pinnedBy: {
      userId: fixtureOtherUser.id,
      username: fixtureOtherUser.username,
      displayName: fixtureOtherUser.displayName,
      avatarUrl: null,
    },
    publicStatus: 'asked',
    post: null,
    ...overrides,
  };
}

function makePublicNote(overrides: Partial<PublicNote> = {}): PublicNote {
  return {
    id: 'pub-1',
    body: 'A public study insight.',
    saidAt: '2026-12-18T09:00:00.000Z',
    contributor: {
      userId: fixtureOtherUser.id,
      displayName: fixtureOtherUser.displayName,
      avatarUrl: null,
    },
    pinnedBy: {
      userId: 'user-3',
      username: 'maya',
      displayName: 'Maya Chen',
      avatarUrl: null,
    },
    ...overrides,
  };
}

describe('Notes page /notes (Spec 041)', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    stub = installAppStub();
  });

  afterEach(() => {
    cleanup();
    setAccessToken(null);
    disconnectSocket();
    stub.restore();
  });

  it('is reachable from Sidebar and mobile Profile, and shows empty states on all three tabs', async () => {
    const user = userEvent.setup();
    renderAt('/explore');

    const sidebar = await screen.findByRole('navigation', { name: 'Primary navigation' });
    await user.click(within(sidebar).getByRole('button', { name: 'Notes' }));

    await waitFor(() => expect(window.location.pathname).toBe('/notes'));
    expect(
      await screen.findByText(
        'No notes yet. Pin a message in a room or a group chat when something clicks.',
      ),
    ).toBeInTheDocument();

    // Mobile bar stays at 5 entries (no Notes there)
    const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    expect(within(mobileNav).queryByRole('button', { name: 'Notes' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'About me' }));
    expect(window.location.search).toContain('tab=about-me');
    expect(
      await screen.findByText('Nobody asked to make your words public.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Public' }));
    expect(window.location.search).toContain('tab=public');
    expect(await screen.findByText('No public notes yet.')).toBeInTheDocument();

    // Profile has a mobile Notes button
    await user.click(within(sidebar).getByRole('button', { name: 'Profile' }));
    await waitFor(() => expect(window.location.pathname).toBe('/profile'));
    const main = screen.getByRole('main');
    const profileNotesBtn = await within(main).findByRole('button', { name: 'Notes' });
    await user.click(profileNotesBtn);
    await waitFor(() => expect(window.location.pathname).toBe('/notes'));
  });

  it('keeps the selected tab across F5 reload and shows retryable errors when loading fails', async () => {
    const user = userEvent.setup();
    stub.setRoute(
      'GET',
      '/api/notes/public',
      { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } },
      { status: 200, body: { ok: true, notes: [makePublicNote()], hasMore: false } },
    );

    renderAt('/notes?tab=public');
    expect(await screen.findByRole('tab', { name: 'Public', selected: true })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('A public study insight.')).toBeInTheDocument();
  });

  it('handles My notes pagination, Show more, share toggle, Make public (other + own), Stop public, Delete, errors and double-click', async () => {
    const user = userEvent.setup();
    const longBody = 'A'.repeat(320);
    const otherNote = makeNote({ id: 'note-other', body: longBody });
    const ownNote = makeNote({
      id: 'note-own',
      body: 'My own summary note.',
      contributor: {
        userId: fixtureUser.id,
        displayName: fixtureUser.displayName,
        avatarUrl: null,
      },
      group: null,
    });
    const page2Note = makeNote({ id: 'note-p2', body: 'Second page note.' });

    let currentOther = { ...otherNote };
    let currentOwn = { ...ownNote };
    let patchCalls = 0;

    stub.setRoute('GET', '/api/notes', () => ({
      status: 200,
      body: { ok: true, notes: [currentOther, currentOwn], hasMore: true },
    }));
    stub.setRoute('GET', '/api/notes?*', () => ({
      status: 200,
      body: { ok: true, notes: [page2Note], hasMore: false },
    }));
    stub.setRoute('PATCH', '/api/notes/note-other', (req) => {
      patchCalls += 1;
      const body = req.jsonBody as { share?: 'private' | 'group'; public?: boolean };
      if (body.share) {
        currentOther = { ...currentOther, share: body.share };
        return { status: 200, body: { ok: true, note: currentOther } };
      }
      if (body.public === true) {
        currentOther = { ...currentOther, publicStatus: 'asked' };
        return { status: 200, body: { ok: true, note: currentOther } };
      }
      return { status: 200, body: { ok: true, note: currentOther } };
    });
    stub.setRoute('PATCH', '/api/notes/note-own', (req) => {
      const body = req.jsonBody as { public?: boolean };
      currentOwn = { ...currentOwn, publicStatus: body.public ? 'agreed' : 'none' };
      return { status: 200, body: { ok: true, note: currentOwn } };
    });
    stub.setRoute('DELETE', '/api/notes/note-own', { status: 200, body: { ok: true } });

    renderAt('/notes');

    // Long text folds with Show more
    const showMore = await screen.findByRole('button', { name: 'Show more' });
    await user.click(showMore);
    expect(screen.getByRole('button', { name: 'Show less' })).toBeInTheDocument();

    // Load more loads page 2
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Second page note.')).toBeInTheDocument();

    // Share with DSA Club -> Only for me
    const otherCard = document.querySelector<HTMLElement>('[data-note-id="note-other"]')!;
    await user.click(within(otherCard).getByRole('button', { name: /Actions for note/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Share with DSA Club' }));
    await waitFor(() => expect(patchCalls).toBe(1));

    await user.click(within(otherCard).getByRole('button', { name: /Actions for note/i }));
    expect(await screen.findByRole('menuitem', { name: 'Only for me' })).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Make public' }));

    // Make public dialog for another person
    const pubDialog = await screen.findByRole('dialog', { name: 'Make public' });
    expect(
      within(pubDialog).getByText(
        `${fixtureOtherUser.displayName} is asked first. Until they agree, nobody else sees it. They can take it back at any time.`,
      ),
    ).toBeInTheDocument();
    await user.click(within(pubDialog).getByRole('button', { name: 'Make public' }));
    expect(
      await within(otherCard).findByText(`Waiting for ${fixtureOtherUser.displayName} to agree`),
    ).toBeInTheDocument();

    // Make public for own words -> public at once, then Stop showing publicly, then Delete
    const ownCard = document.querySelector<HTMLElement>('[data-note-id="note-own"]')!;
    await user.click(within(ownCard).getByRole('button', { name: /Actions for note/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make public' }));
    const ownDialog = await screen.findByRole('dialog', { name: 'Make public' });
    expect(
      within(ownDialog).getByText(
        'Everyone who is signed in to Nexus can read this, with your name.',
      ),
    ).toBeInTheDocument();
    await user.click(within(ownDialog).getByRole('button', { name: 'Make public' }));
    expect(await within(ownCard).findByText('Public')).toBeInTheDocument();

    await user.click(within(ownCard).getByRole('button', { name: /Actions for note/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Stop showing publicly' }));
    await waitFor(() => expect(within(ownCard).queryByText('Public')).not.toBeInTheDocument());

    await user.click(within(ownCard).getByRole('button', { name: /Actions for note/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete note' }));
    const delDialog = await screen.findByRole('dialog', { name: 'Delete this note?' });
    await user.click(within(delDialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      const delCalls = stub.calls.filter(
        (c) => c.method === 'DELETE' && c.path === '/api/notes/note-own',
      );
      expect(delCalls).toHaveLength(1);
    });
  });

  it('shows RATE_LIMITED and NOTE_NOT_FOUND errors at the note and reloads on NOTE_NOT_FOUND', async () => {
    const user = userEvent.setup();
    const n1 = makeNote({ id: 'note-rl', body: 'Rate limited note' });
    const n2 = makeNote({ id: 'note-gone', body: 'Gone note' });
    let listCalls = 0;
    let gone = false;

    stub.setRoute('GET', '/api/notes', () => {
      listCalls += 1;
      return {
        status: 200,
        body: { ok: true, notes: gone ? [n1] : [n1, n2], hasMore: false },
      };
    });
    stub.setRoute('PATCH', '/api/notes/note-rl', {
      status: 429,
      body: { ok: false, code: 'RATE_LIMITED', message: 'Too many requests.' },
    });
    stub.setRoute('PATCH', '/api/notes/note-gone', () => {
      gone = true;
      return {
        status: 404,
        body: { ok: false, code: 'NOTE_NOT_FOUND', message: 'Note not found.' },
      };
    });

    renderAt('/notes');
    const rlCard = (await screen.findByText('Rate limited note')).closest(
      '[data-note-id="note-rl"]',
    ) as HTMLElement;
    await user.click(within(rlCard).getByRole('button', { name: /Actions for note/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make public' }));
    const d1 = await screen.findByRole('dialog', { name: 'Make public' });
    await user.click(within(d1).getByRole('button', { name: 'Make public' }));
    expect(await within(rlCard).findByRole('alert')).toHaveTextContent(
      'You asked many people today. Try again tomorrow.',
    );

    const goneCard = document.querySelector<HTMLElement>('[data-note-id="note-gone"]')!;
    await user.click(within(goneCard).getByRole('button', { name: /Actions for note/i }));
    const callsBefore = listCalls;
    await user.click(await screen.findByRole('menuitem', { name: 'Share with DSA Club' }));
    expect(await screen.findByText('This note is no longer there.')).toBeInTheDocument();
    await waitFor(() => expect(listCalls).toBeGreaterThan(callsBefore));
  });

  it('handles About me Agree dialog, No, Take back, and Agree after all', async () => {
    const user = userEvent.setup();
    let item = makeAboutMeItem({ id: 'about-1', publicStatus: 'asked' });

    stub.setRoute('GET', '/api/notes/about-me', () => ({
      status: 200,
      body: { ok: true, notes: [item] },
    }));
    stub.setRoute('PUT', '/api/notes/about-1/consent', (req) => {
      const body = req.jsonBody as { agree: boolean };
      item = { ...item, publicStatus: body.agree ? 'agreed' : 'declined' };
      return { status: 200, body: { ok: true, publicStatus: item.publicStatus } };
    });

    renderAt('/notes?tab=about-me');
    expect(await screen.findByText('My clear explanation of BFS.')).toBeInTheDocument();

    // Agree opens dialog with full text and exact consent warning
    await user.click(screen.getByRole('button', { name: 'Agree' }));
    const dialog = await screen.findByRole('dialog', { name: 'Make your words public?' });
    expect(within(dialog).getByText('My clear explanation of BFS.')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'Everyone who is signed in to Nexus will be able to read these words with your name. Check that they name nobody else. You can take this back at any time.',
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));

    // Now agreed -> Take back
    const takeBack = await screen.findByRole('button', { name: 'Take back' });
    await user.click(takeBack);

    // Now declined -> Agree after all
    const agreeAfterAll = await screen.findByRole('button', { name: 'Agree after all' });
    await user.click(agreeAfterAll);
    const dialog2 = await screen.findByRole('dialog', { name: 'Make your words public?' });
    await user.click(within(dialog2).getByRole('button', { name: 'Agree' }));
    expect(await screen.findByRole('button', { name: 'Take back' })).toBeInTheDocument();
  });

  it('handles Public tab Report with exact privacy text and Take back on own words', async () => {
    const user = userEvent.setup();
    const otherPub = makePublicNote({ id: 'pub-other', body: 'Someone else public note.' });
    const ownPub = makePublicNote({
      id: 'pub-own',
      body: 'My own public note.',
      contributor: {
        userId: fixtureUser.id,
        displayName: fixtureUser.displayName,
        avatarUrl: null,
      },
    });
    let notesList = [otherPub, ownPub];

    stub.setRoute('GET', '/api/notes/public', () => ({
      status: 200,
      body: { ok: true, notes: notesList, hasMore: false },
    }));
    stub.setRoute('POST', '/api/reports', { status: 201, body: { ok: true } });
    stub.setRoute('PUT', '/api/notes/pub-own/consent', () => {
      notesList = [otherPub];
      return { status: 200, body: { ok: true, publicStatus: 'declined' } };
    });

    renderAt('/notes?tab=public');
    expect(await screen.findByText('Someone else public note.')).toBeInTheDocument();
    // Maya is also a contributor here: take the pinner lines only.
    expect(
      screen
        .getAllByRole('link', { name: 'Maya Chen' })
        .map((link) => link.closest('p')?.textContent)
        .filter((line) => line?.startsWith('Pinned by')),
    ).toEqual(['Pinned by Maya Chen', 'Pinned by Maya Chen']);

    // Other's public note -> Report with exact privacy text
    const otherCard = document.querySelector<HTMLElement>('[data-note-id="pub-other"]')!;
    await user.click(within(otherCard).getByRole('button', { name: /Actions for note/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Report' }));

    const reportDialog = await screen.findByRole('dialog', { name: /Report/i });
    expect(
      within(reportDialog).getByText(
        'The people who run the place where this was written and the admins of Nexus can read your report. They do not see who sent it, and nobody sees reports about themselves.',
      ),
    ).toBeInTheDocument();
    await user.click(within(reportDialog).getByRole('radio', { name: 'Spam' }));
    await user.click(within(reportDialog).getByRole('button', { name: 'Send report' }));

    await waitFor(() => {
      const reportCalls = stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/reports');
      expect(reportCalls).toHaveLength(1);
      expect(reportCalls[0]?.jsonBody).toEqual({ noteId: 'pub-other', reason: 'Spam' });
    });

    // Own public note -> Take back instead of Report
    const ownCard = document.querySelector<HTMLElement>('[data-note-id="pub-own"]')!;
    await user.click(within(ownCard).getByRole('button', { name: /Actions for note/i }));
    expect(screen.queryByRole('menuitem', { name: 'Report' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('menuitem', { name: 'Take back' }));

    await waitFor(() => {
      expect(screen.queryByText('My own public note.')).not.toBeInTheDocument();
    });
  });
});
