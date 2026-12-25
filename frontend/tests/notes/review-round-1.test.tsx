import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import type { Note, NotesAboutMeResponse, PublicNote } from '@nexus/contracts';
import { setAccessToken } from '../../src/lib/http';
import { disconnectSocket } from '../../src/lib/socket';
import { answerJoin, installAppStub, makeQuestion, renderAt, ROOM_PATH } from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { fixtureOtherLiveParticipant, fixtureOtherUser, fixtureUser } from '../helpers/fixtures';
import { GROUP_ID, held, installGroupsApp, ok, refuse, renderPath } from '../helpers/groups-app';
import { emitNotificationNew, makeNotification } from '../helpers/notifications';
import { mockMedia } from '../helpers/media';

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note-r1-1',
    body: 'Check loop invariants carefully.',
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
    group: { id: GROUP_ID, name: 'DSA Club' },
    share: 'private',
    publicStatus: 'none',
    post: null,
    ...overrides,
  };
}

function makeAboutMe(
  overrides: Partial<NotesAboutMeResponse['notes'][number]> = {},
): NotesAboutMeResponse['notes'][number] {
  return {
    id: 'about-r1-1',
    body: 'My explanation of topological sort.',
    saidAt: '2026-12-21T10:00:00.000Z',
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

function makePublic(overrides: Partial<PublicNote> = {}): PublicNote {
  return {
    id: 'pub-r1-1',
    body: 'Public note page 1.',
    saidAt: '2026-12-19T08:00:00.000Z',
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

describe('Spec 041 Review Round 1: room pin & accepted answer report', () => {
  let media: ReturnType<typeof mockMedia>;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    media = mockMedia();
  });

  afterEach(() => {
    cleanup();
    setAccessToken(null);
    disconnectSocket();
    media.restore();
  });

  it('pins and reports an accepted answer, and pins own message as a normal member', async () => {
    const user = userEvent.setup();
    const stub = installAppStub();
    stub.setRoute('POST', '/api/notes', { status: 201, body: { ok: true, note: makeNote() } });
    stub.setRoute('POST', '/api/reports', { status: 201, body: { ok: true } });

    try {
      renderAt(ROOM_PATH);
      await enterThroughPreview(user);
      const q = makeQuestion('q-acc', {
        body: 'How does Bellman-Ford handle negative cycles?',
        answerCount: 1,
        acceptedAnswer: {
          messageId: 'ans-acc-1',
          body: 'Run a V-th relaxation pass; any improvement signals a negative cycle.',
          createdAt: '2026-12-20T10:02:00.000Z',
          senderUserId: fixtureOtherUser.id,
          senderName: fixtureOtherUser.displayName,
          senderAvatarUrl: null,
        },
      });
      await answerJoin(pool.room, {
        phase: 'DISCUSSION',
        participants: [
          {
            userId: fixtureUser.id,
            username: fixtureUser.username,
            displayName: fixtureUser.displayName,
            avatarUrl: fixtureUser.avatarUrl,
            headline: fixtureUser.headline,
            level: fixtureUser.level,
            role: 'member',
            connected: true,
            socketId: 'sock-self',
            isMicOn: false,
            isCameraOn: false,
            isScreenSharing: false,
            status: 'coding',
          },
          { ...fixtureOtherLiveParticipant, role: 'host' },
        ],
        questions: [q],
        messages: [
          {
            id: 'msg-member-own',
            body: 'My own message as a regular member.',
            messageType: 'text',
            createdAt: '2026-12-20T10:00:00.000Z',
            senderUserId: fixtureUser.id,
            senderName: fixtureUser.displayName,
            senderAvatarUrl: null,
            questionId: null,
            reactions: [],
            mentions: [],
          },
        ],
      });

      // Normal member can pin their own message
      const ownRow = document.querySelector<HTMLElement>('[data-message-id="msg-member-own"]')!;
      await user.click(within(ownRow).getByRole('button', { name: /Actions for message/i }));
      await user.click(await screen.findByRole('menuitem', { name: 'Pin as note' }));
      const pinDialog1 = await screen.findByRole('dialog', { name: 'Pin as note' });
      await user.click(within(pinDialog1).getByRole('button', { name: 'Pin' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Pin as note' })).toBeNull());

      // Open accepted answer under Questions -> Report actually opens ReportDialog and submits
      await user.click(screen.getByRole('tab', { name: /Questions/i }));
      await user.click(await screen.findByRole('button', { name: /1 answer/i }));
      const accCard = document.querySelector<HTMLElement>('[data-answer-id="ans-acc-1"]')!;
      await user.click(within(accCard).getByRole('button', { name: /Actions for answer/i }));
      await user.click(await screen.findByRole('menuitem', { name: 'Report' }));

      const reportDialog = await screen.findByRole('dialog', { name: 'Report this message' });
      await user.click(within(reportDialog).getByRole('radio', { name: 'Spam' }));
      await user.click(within(reportDialog).getByRole('button', { name: 'Send report' }));
      await waitFor(() => {
        const repCalls = stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/reports');
        expect(repCalls).toHaveLength(1);
        expect(repCalls[0]?.jsonBody).toMatchObject({
          roomId: 'room-1',
          targetType: 'message',
          targetId: 'ans-acc-1',
        });
      });

      // Accepted answer can also be pinned
      await user.click(within(accCard).getByRole('button', { name: /Actions for answer/i }));
      await user.click(await screen.findByRole('menuitem', { name: 'Pin as note' }));
      const pinDialog2 = await screen.findByRole('dialog', { name: 'Pin as note' });
      await user.click(within(pinDialog2).getByRole('button', { name: 'Pin' }));
      await waitFor(() => {
        const pinCalls = stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/notes');
        expect(pinCalls.map((c) => (c.jsonBody as { messageId: string }).messageId)).toEqual([
          'msg-member-own',
          'ans-acc-1',
        ]);
      });
    } finally {
      cleanup();
      stub.restore();
    }
  });

  it('invalidates note lists on room message:deleted', async () => {
    const user = userEvent.setup();
    const stub = installAppStub();
    let notesLoads = 0;
    stub.setRoute('GET', '/api/notes', () => {
      notesLoads += 1;
      return {
        status: 200,
        body: { ok: true, notes: notesLoads === 1 ? [makeNote()] : [], hasMore: false },
      };
    });

    try {
      renderAt('/notes');
      expect(await screen.findByText('Check loop invariants carefully.')).toBeInTheDocument();
      const before = notesLoads;

      const sidebar = screen.getByRole('navigation', { name: 'Primary navigation' });
      await user.click(within(sidebar).getByRole('button', { name: 'Study Room' }));
      await user.click(await screen.findByRole('button', { name: /DSA - Graph Sprint/i }));
      await enterThroughPreview(user);
      await answerJoin(pool.room, { phase: 'DISCUSSION' });

      await act(async () => {
        pool.room.trigger('message:deleted', { roomId: 'room-1', messageId: 'msg-1' });
      });

      await user.click(within(sidebar).getByRole('button', { name: 'Notes' }));
      await waitFor(() => expect(notesLoads).toBeGreaterThan(before));
    } finally {
      cleanup();
      stub.restore();
    }
  });
});

describe('Spec 041 Review Round 1: race safety, AboutMe copy, focus, errors, live invalidation & pagination', () => {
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

  it('AboutMe renders "<name> asks to make your words public.", handles No + focus, held GET race, and failed consent invalidation', async () => {
    const user = userEvent.setup();
    let status: 'asked' | 'agreed' | 'declined' = 'asked';
    let aboutGets = 0;
    const staleGet = held({
      status: 200,
      body: { ok: true, notes: [makeAboutMe({ publicStatus: 'agreed' })] },
    });
    let holdNextGet = false;

    stub.setRoute('GET', '/api/notes/about-me', () => {
      aboutGets += 1;
      if (holdNextGet) {
        holdNextGet = false;
        return staleGet.promise;
      }
      return { status: 200, body: { ok: true, notes: [makeAboutMe({ publicStatus: status })] } };
    });

    let failConsent = false;
    let consentCalls = 0;
    stub.setRoute('PUT', '/api/notes/about-r1-1/consent', (req) => {
      consentCalls += 1;
      if (failConsent) {
        return { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } };
      }
      const body = req.jsonBody as { agree: boolean };
      status = body.agree ? 'agreed' : 'declined';
      return { status: 200, body: { ok: true, publicStatus: status } };
    });

    renderAt('/notes?tab=about-me');
    expect(
      await screen.findByText(`${fixtureOtherUser.displayName} asks to make your words public.`),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Asked by /i)).not.toBeInTheDocument();

    // Click "No" -> transitions to declined and keeps focus off document.body
    await user.click(screen.getByRole('button', { name: 'No' }));
    expect(await screen.findByRole('button', { name: 'Agree after all' })).toBeInTheDocument();
    expect(document.activeElement).not.toBe(document.body);

    // Agree -> agreed
    await user.click(screen.getByRole('button', { name: 'Agree after all' }));
    const dialog = await screen.findByRole('dialog', { name: 'Make your words public?' });
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    expect(await screen.findByRole('button', { name: 'Take back' })).toBeInTheDocument();

    // Trigger a held GET (e.g. from notification:new) that will resolve with stale 'agreed'
    holdNextGet = true;
    await emitNotificationNew(
      pool.live,
      makeNotification({ type: 'note_public_asked', noteId: 'about-r1-1' }),
      1,
    );

    // Click "Take back" while stale GET is in flight -> cancels older GET, stays declined
    await user.click(screen.getByRole('button', { name: 'Take back' }));
    expect(await screen.findByRole('button', { name: 'Agree after all' })).toBeInTheDocument();
    expect(document.activeElement).not.toBe(document.body);
    await staleGet.release();
    expect(screen.getByRole('button', { name: 'Agree after all' })).toBeInTheDocument();

    // Failed consent (500) invalidates note lists so screen never keeps an assumed state
    const getsBeforeFail = aboutGets;
    failConsent = true;
    await user.click(screen.getByRole('button', { name: 'Agree after all' }));
    const dialog2 = await screen.findByRole('dialog', { name: 'Make your words public?' });
    await user.click(within(dialog2).getByRole('button', { name: 'Agree' }));
    expect(await within(dialog2).findByRole('alert')).toBeInTheDocument();
    await waitFor(() => expect(aboutGets).toBeGreaterThan(getsBeforeFail));
    expect(consentCalls).toBe(4);
  });

  it('handles double click guard, INVALID_STATE, deleted contributor, failed My notes load, and failed Load more keeping existing list', async () => {
    const user = userEvent.setup();
    const noteInv = makeNote({ id: 'note-inv', body: 'Cannot make public note.' });
    const noteDeleted = makeNote({
      id: 'note-del-user',
      body: 'Note from deleted contributor.',
      contributor: { userId: null, displayName: 'Deleted user', avatarUrl: null },
      group: null,
    });
    const slowPatch = held({ status: 409, body: { ok: false, code: 'INVALID_STATE', message: 'Invalid state.' } });
    let patchCount = 0;

    stub.setRoute(
      'GET',
      '/api/notes',
      { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Fail 1' } },
      { status: 200, body: { ok: true, notes: [noteInv, noteDeleted], hasMore: true } },
    );
    stub.setRoute(
      'GET',
      '/api/notes?*',
      { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Page 2 failed' } },
      { status: 200, body: { ok: true, notes: [makeNote({ id: 'note-p2', body: 'Loaded page 2.' })], hasMore: false } },
    );
    stub.setRoute('PATCH', '/api/notes/note-inv', () => {
      patchCount += 1;
      return slowPatch.promise;
    });

    renderAt('/notes');
    // Initial load failure shows LoadFailed with Try again
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Cannot make public note.')).toBeInTheDocument();

    // Deleted contributor shows "Deleted user" and does not offer Make public
    const delCard = document.querySelector<HTMLElement>('[data-note-id="note-del-user"]')!;
    expect(delCard.textContent).toContain('Deleted user said this on');
    await user.click(within(delCard).getByRole('button', { name: /Actions for note/i }));
    expect(screen.queryByRole('menuitem', { name: 'Make public' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Failed Load more keeps already-shown notes and shows inline Try again
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByText('Cannot make public note.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Loaded page 2.')).toBeInTheDocument();

    // Double click Make public confirm sends only 1 request and shows INVALID_STATE at note
    const invCard = document.querySelector<HTMLElement>('[data-note-id="note-inv"]')!;
    await user.click(within(invCard).getByRole('button', { name: /Actions for note/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Make public' }));
    const dialog = await screen.findByRole('dialog', { name: 'Make public' });
    await user.dblClick(within(dialog).getByRole('button', { name: 'Make public' }));
    await slowPatch.release();
    expect(patchCount).toBe(1);
    expect(await within(invCard).findByRole('alert')).toHaveTextContent(
      'This note cannot be made public.',
    );
  });

  it('handles Public pagination, refused report, Take back focus, About me failed load + NOTE_NOT_FOUND consent, and real URL reload', async () => {
    const user = userEvent.setup();
    const p1 = makePublic({ id: 'pub-1', body: 'Public item 1' });
    const pOwn = makePublic({
      id: 'pub-own',
      body: 'My own public item',
      contributor: { userId: fixtureUser.id, displayName: fixtureUser.displayName, avatarUrl: null },
    });
    const p2 = makePublic({ id: 'pub-2', body: 'Public item 2' });
    let pubList = [p1, pOwn];

    stub.setRoute('GET', '/api/notes/public', () => ({
      status: 200,
      body: { ok: true, notes: pubList, hasMore: true },
    }));
    stub.setRoute('GET', '/api/notes/public?*', {
      status: 200,
      body: { ok: true, notes: [p2], hasMore: false },
    });
    stub.setRoute('POST', '/api/reports', {
      status: 429,
      body: { ok: false, code: 'RATE_LIMITED', message: 'Too many reports.' },
    });
    stub.setRoute('PUT', '/api/notes/pub-own/consent', () => {
      pubList = [p1];
      return { status: 200, body: { ok: true, publicStatus: 'declined' } };
    });
    stub.setRoute(
      'GET',
      '/api/notes/about-me',
      { status: 500, body: { ok: false, code: 'INTERNAL', message: 'About me failed' } },
      { status: 200, body: { ok: true, notes: [makeAboutMe({ id: 'about-gone' })] } },
      { status: 200, body: { ok: true, notes: [] } },
    );
    stub.setRoute('PUT', '/api/notes/about-gone/consent', {
      status: 404,
      body: { ok: false, code: 'NOTE_NOT_FOUND', message: 'Note not found.' },
    });

    // Real reload: render at /notes?tab=public, unmount, remount at same URL
    renderAt('/notes?tab=public');
    expect(await screen.findByText('Public item 1')).toBeInTheDocument();
    cleanup();
    renderAt(window.location.pathname + window.location.search);
    expect(await screen.findByRole('tab', { name: 'Public', selected: true })).toBeInTheDocument();

    // Load more on Public
    await user.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Public item 2')).toBeInTheDocument();

    // Refused report shows error inside ReportDialog
    const card1 = document.querySelector<HTMLElement>('[data-note-id="pub-1"]')!;
    await user.click(within(card1).getByRole('button', { name: /Actions for note/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Report' }));
    const repDialog = await screen.findByRole('dialog', { name: /Report/i });
    await user.click(within(repDialog).getByRole('radio', { name: 'Spam' }));
    await user.click(within(repDialog).getByRole('button', { name: 'Send report' }));
    expect(await within(repDialog).findByRole('alert')).toBeInTheDocument();
    await user.click(within(repDialog).getByRole('button', { name: 'Cancel' }));

    // Take back on Public keeps focus off document.body
    const ownCard = document.querySelector<HTMLElement>('[data-note-id="pub-own"]')!;
    await user.click(within(ownCard).getByRole('button', { name: /Actions for note/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Take back' }));
    await waitFor(() => expect(screen.queryByText('My own public item')).not.toBeInTheDocument());
    expect(document.activeElement).not.toBe(document.body);

    // About me failed load -> retry -> NOTE_NOT_FOUND consent
    await user.click(screen.getByRole('tab', { name: 'About me' }));
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    await user.click(await screen.findByRole('button', { name: 'No' }));
    expect(await screen.findByText('This note is no longer there.')).toBeInTheDocument();
  });

  it('handles GroupNotes failed load and Load more pagination with inline retry', async () => {
    const user = userEvent.setup();
    const app = installGroupsApp();
    app.api.setRoute(
      'GET',
      `/api/groups/${GROUP_ID}/notes`,
      refuse(500, 'INTERNAL'),
      ok({ notes: [makeNote({ id: 'gn-1', body: 'Group note page 1' })], hasMore: true }),
    );
    app.api.setRoute(
      'GET',
      `/api/groups/${GROUP_ID}/notes?*`,
      refuse(500, 'INTERNAL'),
      ok({ notes: [makeNote({ id: 'gn-2', body: 'Group note page 2' })], hasMore: false }),
    );

    try {
      await renderPath(`/groups/${GROUP_ID}?tab=notes`);
      await user.click(await screen.findByRole('button', { name: 'Try again' }));
      expect(await screen.findByText('Group note page 1')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Load more' }));
      expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
      expect(screen.getByText('Group note page 1')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText('Group note page 2')).toBeInTheDocument();
    } finally {
      cleanup();
      app.api.restore();
    }
  });
});
