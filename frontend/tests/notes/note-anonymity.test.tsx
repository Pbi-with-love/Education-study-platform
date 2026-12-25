import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import type { Note, PublicNote } from '@nexus/contracts';
import { setAccessToken } from '../../src/lib/http';
import { disconnectSocket } from '../../src/lib/socket';
import { installAppStub, renderAt } from '../helpers/app';
import { fixtureOtherUser, fixtureUser } from '../helpers/fixtures';
import { GROUP_ID, installGroupsApp, ok, renderPath } from '../helpers/groups-app';

function makeServerAnswerNote(id: string): Note {
  return {
    id,
    body: 'Use a min-heap for Dijkstra.',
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
    question: { body: 'How do you keep Dijkstra fast?' },
    group: { id: GROUP_ID, name: 'DSA Club' },
    share: 'group',
    publicStatus: 'none',
    post: null,
  };
}

function makeServerPublicNote(id: string): PublicNote {
  return {
    id,
    body: 'Use a min-heap for Dijkstra.',
    saidAt: '2026-12-20T10:00:00.000Z',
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
  };
}

describe('Note anonymity rule across rendered pages (Spec 041)', () => {
  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    setAccessToken(null);
    disconnectSocket();
  });

  it('shows only "Answer to: <text>" on My notes and never reveals or hints at the asker', async () => {
    const stub = installAppStub();
    stub.setRoute('GET', '/api/notes', {
      status: 200,
      body: { ok: true, notes: [makeServerAnswerNote('note-anon-1')], hasMore: false },
    });

    try {
      renderAt('/notes?tab=mine');
      await screen.findByText('Use a min-heap for Dijkstra.');
      const card = document.querySelector<HTMLElement>('[data-note-id="note-anon-1"]')!;
      expect(card.textContent).toContain('Answer to: How do you keep Dijkstra fast?');
      expect(card.textContent).not.toMatch(/anonymous|asked by/i);
    } finally {
      cleanup();
      stub.restore();
    }
  });

  it('renders Group notes without revealing or hinting at who asked the question', async () => {
    const app = installGroupsApp();
    app.api.setRoute(
      'GET',
      `/api/groups/${GROUP_ID}/notes`,
      ok({ notes: [makeServerAnswerNote('note-group-1')], hasMore: false }),
    );

    try {
      await renderPath(`/groups/${GROUP_ID}?tab=notes`);
      await screen.findByText('Use a min-heap for Dijkstra.');
      const card = document.querySelector<HTMLElement>('[data-note-id="note-group-1"]')!;
      expect(card.textContent).toContain('Answer to: How do you keep Dijkstra fast?');
      expect(card.textContent).not.toMatch(/anonymous|asked by/i);
    } finally {
      cleanup();
      app.api.restore();
    }
  });

  it('renders Public notes without question text or any asker hint', async () => {
    const stub = installAppStub();
    stub.setRoute('GET', '/api/notes/public', {
      status: 200,
      body: { ok: true, notes: [makeServerPublicNote('note-pub-1')], hasMore: false },
    });

    try {
      renderAt('/notes?tab=public');
      await screen.findByText('Use a min-heap for Dijkstra.');
      const card = document.querySelector<HTMLElement>('[data-note-id="note-pub-1"]')!;
      expect(card.textContent).not.toContain('Answer to:');
      expect(card.textContent).not.toContain('How do you keep Dijkstra fast?');
      expect(card.textContent).not.toMatch(/anonymous|asked by/i);
    } finally {
      cleanup();
      stub.restore();
    }
  });
});
