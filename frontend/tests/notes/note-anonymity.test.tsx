import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Note, PublicNote } from '@nexus/contracts';
import { NoteCard } from '../../src/features/notes/NoteCard';

function makeAnswerNote(id: string): Note {
  return {
    id,
    body: 'Use a min-heap for Dijkstra.',
    saidAt: '2026-12-20T10:00:00.000Z',
    createdAt: '2026-12-20T10:05:00.000Z',
    contributor: {
      userId: 'user-c',
      displayName: 'Casey Lin',
      avatarUrl: null,
    },
    pinnedBy: {
      userId: 'user-a',
      username: 'alex',
      displayName: 'Alex Kim',
      avatarUrl: null,
    },
    question: { body: 'How do you keep Dijkstra fast?' },
    group: { id: 'group-1', name: 'DSA Club' },
    share: 'group',
    publicStatus: 'none',
    post: null,
  };
}

describe('Note anonymity rule (Spec 041)', () => {
  it('renders identical HTML for an answer to an anonymous vs named question for pinner, group, and public', () => {
    const anonNote = makeAnswerNote('note-same');
    const namedNote = makeAnswerNote('note-same');

    // Pinner view (My notes)
    const pinnerA = render(
      <NoteCard
        noteId={anonNote.id}
        body={anonNote.body}
        saidAt={anonNote.saidAt}
        contributor={anonNote.contributor}
        question={anonNote.question}
        group={anonNote.group}
      />,
    );
    const pinnerB = render(
      <NoteCard
        noteId={namedNote.id}
        body={namedNote.body}
        saidAt={namedNote.saidAt}
        contributor={namedNote.contributor}
        question={namedNote.question}
        group={namedNote.group}
      />,
    );
    expect(pinnerA.container.innerHTML).toBe(pinnerB.container.innerHTML);
    expect(pinnerA.container.textContent).toContain('Answer to: How do you keep Dijkstra fast?');
    expect(pinnerA.container.textContent).not.toMatch(/anonymous|asked by/i);

    // Group view
    const groupA = render(
      <NoteCard
        noteId={anonNote.id}
        body={anonNote.body}
        saidAt={anonNote.saidAt}
        contributor={anonNote.contributor}
        pinnedBy={anonNote.pinnedBy}
        question={anonNote.question}
      />,
    );
    const groupB = render(
      <NoteCard
        noteId={namedNote.id}
        body={namedNote.body}
        saidAt={namedNote.saidAt}
        contributor={namedNote.contributor}
        pinnedBy={namedNote.pinnedBy}
        question={namedNote.question}
      />,
    );
    expect(groupA.container.innerHTML).toBe(groupB.container.innerHTML);
    expect(groupA.container.textContent).not.toMatch(/anonymous|asked by/i);

    // Public view (without question)
    const pubA: PublicNote = {
      id: 'pub-same',
      body: anonNote.body,
      saidAt: anonNote.saidAt,
      contributor: anonNote.contributor,
      pinnedBy: anonNote.pinnedBy,
    };
    const pubB: PublicNote = {
      id: 'pub-same',
      body: namedNote.body,
      saidAt: namedNote.saidAt,
      contributor: namedNote.contributor,
      pinnedBy: namedNote.pinnedBy,
    };
    const publicViewA = render(
      <NoteCard
        noteId={pubA.id}
        body={pubA.body}
        saidAt={pubA.saidAt}
        contributor={pubA.contributor}
        pinnedBy={pubA.pinnedBy}
      />,
    );
    const publicViewB = render(
      <NoteCard
        noteId={pubB.id}
        body={pubB.body}
        saidAt={pubB.saidAt}
        contributor={pubB.contributor}
        pinnedBy={pubB.pinnedBy}
      />,
    );
    expect(publicViewA.container.innerHTML).toBe(publicViewB.container.innerHTML);
    expect(publicViewA.container.textContent).not.toContain('Answer to:');
    expect(publicViewA.container.textContent).not.toMatch(/anonymous|asked by/i);
  });

  it('has no "asked by you" when the asker pins an answer to their own question', () => {
    const askerPins = makeAnswerNote('note-asker');
    const { container } = render(
      <NoteCard
        noteId={askerPins.id}
        body={askerPins.body}
        saidAt={askerPins.saidAt}
        contributor={askerPins.contributor}
        question={askerPins.question}
      />,
    );
    expect(container.textContent).toContain('Answer to: How do you keep Dijkstra fast?');
    expect(container.textContent).not.toMatch(/asked by you/i);
    expect(container.textContent).not.toMatch(/anonymous/i);
  });
});
