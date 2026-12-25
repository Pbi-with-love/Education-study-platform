import { describe, expect, it } from 'vitest';
import { idsIn, insert, parts, query } from '../../src/features/chat/mentions';

const people = [
  { userId: 'u-sam', username: 'sam', displayName: 'Sam' },
  { userId: 'u-samlee', username: 'sam lee', displayName: 'Sam Lee' },
  { userId: 'u-maya', username: 'mayachen', displayName: 'Maya Chen' },
];

describe('mentions.query', () => {
  it.each([
    ['at the start', '@ma', 3, { start: 0, end: 3, text: 'ma' }],
    ['bare @ at the start', '@', 1, { start: 0, end: 1, text: '' }],
    ['after a space', 'hello @ma', 9, { start: 6, end: 9, text: 'ma' }],
    ['inside a word', 'alex@example.com', 10, null],
    ['after punctuation without space', 'hi,@ma', 6, null],
    ['with a space in the name', 'hi @sam l', 9, { start: 3, end: 9, text: 'sam l' }],
    ['caret in the middle of text', 'hi @ma there', 6, { start: 3, end: 6, text: 'ma' }],
    ['no @ before caret', 'hello world', 11, null],
    ['across a newline', '@maya\nhello', 11, null],
  ])('%s', (_label, text, caret, expected) => {
    expect(query(text, caret)).toEqual(expected);
  });
});

describe('mentions.insert', () => {
  it('inserts @<username> with trailing space at the start', () => {
    expect(insert('@ma', { start: 0, end: 3 }, 'mayachen')).toEqual({
      text: '@mayachen ',
      caret: 10,
    });
  });

  it('inserts in the middle of existing text', () => {
    expect(insert('hello @sa how are you?', { start: 6, end: 9 }, 'sam lee')).toEqual({
      text: 'hello @sam lee  how are you?',
      caret: 15,
    });
  });
});

describe('mentions.idsIn', () => {
  it('matches a longer name before a shorter prefix', () => {
    expect(idsIn('hey @sam lee!', people)).toEqual(['u-samlee']);
  });

  it('matches both when each appears separately', () => {
    expect(idsIn('hey @sam and @sam lee', people)).toEqual(['u-sam', 'u-samlee']);
  });

  it('deduplicates repeated mentions and ignores case', () => {
    expect(idsIn('@MayaChen and @MAYACHEN', people)).toEqual(['u-maya']);
  });

  it('ignores @ inside a word', () => {
    expect(idsIn('email me at test@sam.org', people)).toEqual([]);
  });

  it('caps at 10 distinct mentioned user ids', () => {
    const eleven = Array.from({ length: 11 }, (_, i) => ({
      userId: `u-${i + 1}`,
      username: `user${i + 1}`,
      displayName: `User ${i + 1}`,
    }));
    const text = eleven.map((p) => `@${p.username}`).join(' ');
    const ids = idsIn(text, eleven);
    expect(ids).toHaveLength(10);
    expect(ids).toEqual(eleven.slice(0, 10).map((p) => p.userId));
  });
});

describe('mentions.parts', () => {
  it('returns plain text when there are no mentions', () => {
    expect(parts('hello @mayachen', [])).toEqual([{ type: 'text', text: 'hello @mayachen' }]);
  });

  it('highlights two mentions and leaves unknown @ as plain text', () => {
    expect(
      parts('hi @MayaChen and @stranger and @sam lee!', [
        { userId: 'u-maya', username: 'mayachen' },
        { userId: 'u-samlee', username: 'sam lee' },
      ]),
    ).toEqual([
      { type: 'text', text: 'hi ' },
      { type: 'mention', text: '@MayaChen', userId: 'u-maya', username: 'mayachen' },
      { type: 'text', text: ' and @stranger and ' },
      { type: 'mention', text: '@sam lee', userId: 'u-samlee', username: 'sam lee' },
      { type: 'text', text: '!' },
    ]);
  });

  it('handles adjacent mentions separated by a single space', () => {
    expect(
      parts('@sam @mayachen', [
        { userId: 'u-sam', username: 'sam' },
        { userId: 'u-maya', username: 'mayachen' },
      ]),
    ).toEqual([
      { type: 'mention', text: '@sam', userId: 'u-sam', username: 'sam' },
      { type: 'text', text: ' ' },
      { type: 'mention', text: '@mayachen', userId: 'u-maya', username: 'mayachen' },
    ]);
  });

  it('keeps HTML-like text as plain text', () => {
    expect(
      parts('<b>@mayachen</b>', [{ userId: 'u-maya', username: 'mayachen' }]),
    ).toEqual([{ type: 'text', text: '<b>@mayachen</b>' }]);
    expect(
      parts('<b> @mayachen </b>', [{ userId: 'u-maya', username: 'mayachen' }]),
    ).toEqual([
      { type: 'text', text: '<b> ' },
      { type: 'mention', text: '@mayachen', userId: 'u-maya', username: 'mayachen' },
      { type: 'text', text: ' </b>' },
    ]);
  });
});
