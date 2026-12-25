import { describe, expect, it } from 'vitest';
import {
  answerCountText,
  answerMenu,
  questionMenu,
  topicChoices,
  withdrawText,
} from '../../src/features/board/rules';
import {
  BOARD_A1_ID,
  BOARD_Q1_ID,
  TOPIC_DP_ID,
  TOPIC_GRAPHS_ID,
  TOPIC_OTHER_ID,
  makeBoardAnswer,
  makeBoardQuestion,
} from '../helpers/board';

describe('Spec 047: board rules', () => {
  describe('questionMenu', () => {
    it('returns asker header and withdraw action when isMine is true (named and anonymous)', () => {
      for (const isAnonymous of [false, true]) {
        const menu = questionMenu(
          makeBoardQuestion({ id: BOARD_Q1_ID, isMine: true, isAnonymous }),
        );
        expect(menu.note).toBe('You asked this. Only you see this.');
        expect(menu.actions).toEqual([
          { id: 'withdraw', label: 'Withdraw question', destructive: true, opensDialog: true },
        ]);
      }
    });

    it('returns report action and no note when isMine is false (named and anonymous)', () => {
      for (const isAnonymous of [false, true]) {
        const menu = questionMenu(
          makeBoardQuestion({ id: BOARD_Q1_ID, isMine: false, isAnonymous }),
        );
        expect(menu.note).toBeNull();
        expect(menu.actions).toEqual([
          { id: 'report', label: 'Report', destructive: false, opensDialog: true },
        ]);
      }
    });
  });

  describe('answerMenu', () => {
    it('own answer, not asker: Delete my answer only', () => {
      const items = answerMenu(
        makeBoardAnswer({ id: BOARD_A1_ID, isMine: true, isAccepted: false }),
        false,
      );
      expect(items.map((i) => i.label)).toEqual(['Delete my answer']);
    });

    it('own answer, asker, not accepted: Accept answer and Delete my answer', () => {
      const items = answerMenu(
        makeBoardAnswer({ id: BOARD_A1_ID, isMine: true, isAccepted: false }),
        true,
      );
      expect(items.map((i) => i.label)).toEqual(['Accept answer', 'Delete my answer']);
    });

    it('own answer, asker, already accepted: Delete my answer only (no Accept answer)', () => {
      const items = answerMenu(
        makeBoardAnswer({ id: BOARD_A1_ID, isMine: true, isAccepted: true }),
        true,
      );
      expect(items.map((i) => i.label)).toEqual(['Delete my answer']);
    });

    it('other answer, asker, not accepted: Accept answer, Remove answer, Report', () => {
      const items = answerMenu(
        makeBoardAnswer({ id: BOARD_A1_ID, isMine: false, isAccepted: false }),
        true,
      );
      expect(items.map((i) => i.label)).toEqual(['Accept answer', 'Remove answer', 'Report']);
    });

    it('other answer, asker, already accepted: Remove answer, Report (no Accept answer)', () => {
      const items = answerMenu(
        makeBoardAnswer({ id: BOARD_A1_ID, isMine: false, isAccepted: true }),
        true,
      );
      expect(items.map((i) => i.label)).toEqual(['Remove answer', 'Report']);
    });

    it('other answer, not asker: Report only', () => {
      const items = answerMenu(
        makeBoardAnswer({ id: BOARD_A1_ID, isMine: false, isAccepted: false }),
        false,
      );
      expect(items.map((i) => i.label)).toEqual(['Report']);
    });
  });

  describe('withdrawText', () => {
    it('omits answer count when 0', () => {
      expect(withdrawText(0)).toBe(
        'This erases the question for everyone. The question in the room stays. You can put it on the board again.',
      );
    });

    it('uses singular for 1 answer', () => {
      expect(withdrawText(1)).toBe(
        'This erases the question and its 1 answer for everyone. The question in the room stays. You can put it on the board again.',
      );
    });

    it('uses plural for 3 answers', () => {
      expect(withdrawText(3)).toBe(
        'This erases the question and its 3 answers for everyone. The question in the room stays. You can put it on the board again.',
      );
    });
  });

  describe('answerCountText', () => {
    it('formats 0, 1, and 3 answers', () => {
      expect(answerCountText(0)).toBe('No answers yet');
      expect(answerCountText(1)).toBe('1 answer');
      expect(answerCountText(3)).toBe('3 answers');
    });
  });

  describe('topicChoices', () => {
    const list = [
      { id: TOPIC_GRAPHS_ID, name: 'Graphs' },
      { id: TOPIC_DP_ID, name: 'Dynamic Programming' },
    ];

    it('returns the list unchanged when suggestion is already present', () => {
      expect(topicChoices(list, { id: TOPIC_GRAPHS_ID, name: 'Graphs' })).toEqual(list);
    });

    it('includes the suggestion when it is not in GET /api/topics', () => {
      const extra = { id: TOPIC_OTHER_ID, name: 'Custom Topic' };
      expect(topicChoices(list, extra)).toEqual([extra, ...list]);
    });

    it('returns the list unchanged when there is no suggestion', () => {
      expect(topicChoices(list, null)).toEqual(list);
    });
  });
});
