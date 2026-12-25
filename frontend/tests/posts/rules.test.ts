import { expect, it } from 'vitest';
import { helpfulText, noteChoiceReason, postTextLength, quotedNames } from '../../src/features/posts/rules';
import { quoteStateText } from '../../src/features/notes';
import { makeNote, postAuthor, postId } from '../helpers/posts';

it.each([
  ['agreed', 'Readers see this.'],
  ['asked', `Waiting for ${postAuthor.displayName} to agree. Readers don't see this yet.`],
  ['declined', `${postAuthor.displayName} does not want this to be public. Readers don't see it.`],
  ['none', "You stopped showing this. Readers don't see it."],
] as const)('describes %s and gives deleted contributors precedence', (publicStatus, message) => {
  expect(quoteStateText(makeNote({ publicStatus }))).toBe(message);
  expect(quoteStateText(makeNote({ publicStatus, contributor: { ...postAuthor, userId: null } })))
    .toBe("This account was deleted. Readers don't see these words.");
});

it('uses trimmed code points, distinct people, and server counts', () => {
  expect(postTextLength('  🦉🧠x ')).toBe(3);
  expect(quotedNames([makeNote(), makeNote(), makeNote({ contributor: { ...postAuthor, userId: null } })], 'me')).toEqual([postAuthor.displayName]);
  expect(quotedNames([makeNote()], postAuthor.userId)).toEqual([]);
  expect([0, 1, 7].map(helpfulText)).toEqual(['', 'Marked helpful by 1 person', 'Marked helpful by 7 people']);
});

it('blocks declined, deleted and attached notes, and recognises the current post', () => {
  expect(noteChoiceReason(makeNote())).toBeUndefined();
  expect(noteChoiceReason(makeNote({ publicStatus: 'declined' }))).toBe(`${postAuthor.displayName} does not want this to be public.`);
  expect(noteChoiceReason(makeNote({ contributor: { ...postAuthor, userId: null } }))).toBe('This account was deleted.');
  const attached = makeNote({ post: { id: postId, title: 'My post' } });
  expect(noteChoiceReason(attached)).toBe('Already in your post "My post"');
  expect(noteChoiceReason(attached, postId)).toBeUndefined();
});

it('calculates changes after trim and compares note ids as a set', async () => {
  const { postChanges } = await import('../../src/features/posts/rules');
  const base = { title: 'Title', body: 'Body', noteIds: ['a', 'b'] };
  expect(postChanges(base, { title: 'Title ', body: ' Body ', noteIds: ['b', 'a'] })).toEqual({});
  expect(postChanges(base, { title: 'Edited', body: 'Body', noteIds: ['a', 'c'] })).toEqual({ title: 'Edited', noteIds: ['a', 'c'] });
  expect(postChanges(base, { ...base, body: 'Edited' })).toEqual({ body: 'Edited' });
});
