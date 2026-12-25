import { describe, expect, it } from 'vitest';
import type { Buddy, DayPart, SocialProfile, StudyLevel } from '@nexus/contracts';
import {
  emptySuggestions,
  feedText,
  menuFor,
  personAction,
  reasonTexts,
  type SocialFeedItem,
} from '../../src/features/social/rules';
import { fixtureFeedNote, socialMaya } from '../helpers/social';

function profileWith(overrides: Partial<SocialProfile> = {}): SocialProfile {
  return {
    person: socialMaya,
    isMe: false,
    isFollowing: false,
    followsMe: false,
    canFollow: false,
    isRemoved: false,
    counts: null,
    desk: null,
    ...overrides,
  };
}

describe('Spec 046 social pure rules', () => {
  describe('personAction', () => {
    it('picks me first regardless of other flags', () => {
      const res = personAction(
        profileWith({ isMe: true, isFollowing: true, canFollow: true, isRemoved: true }),
      );
      expect(res.kind).toBe('me');
      expect(res.text).toBe(
        'This is your page. Everyone with an account can open it. They see your name, username and picture and, while you share something, the two numbers and your desk if you switched it on.',
      );
    });

    it('picks following before canFollow when not me', () => {
      const res = personAction(profileWith({ isFollowing: true, canFollow: true }));
      expect(res.kind).toBe('following');
      expect(res.text).toBe('You follow Maya Chen.');
    });

    it('picks canFollow when not me and not following', () => {
      const res = personAction(profileWith({ canFollow: true }));
      expect(res.kind).toBe('can_follow');
      expect(res.text).toBeNull();
    });

    it('falls back to cannot_follow when all flags are false', () => {
      const res = personAction(profileWith());
      expect(res.kind).toBe('cannot_follow');
      expect(res.text).toBe("You can't follow this person right now.");
    });

    it('treats removed + not sharing identically to cannot_follow', () => {
      const a = personAction(profileWith({ isRemoved: false, canFollow: false }));
      const b = personAction(profileWith({ isRemoved: true, canFollow: false }));
      expect(a).toEqual(b);
    });
  });

  describe('menuFor', () => {
    it('returns none for myself regardless of other flags', () => {
      expect(menuFor(profileWith({ isMe: true, followsMe: true, isRemoved: true }))).toEqual({
        kind: 'none',
      });
    });

    it('returns removed state when isRemoved is true', () => {
      expect(menuFor(profileWith({ isRemoved: true, followsMe: false }))).toEqual({
        kind: 'removed',
        text: "You don't let Maya Chen follow you.",
        allowLabel: 'Allow again',
      });
      expect(menuFor(profileWith({ isRemoved: true, followsMe: true }))).toEqual({
        kind: 'removed',
        text: "You don't let Maya Chen follow you.",
        allowLabel: 'Allow again',
      });
    });

    it('returns remove action when they follow me and are not removed', () => {
      expect(menuFor(profileWith({ followsMe: true, isRemoved: false }))).toEqual({
        kind: 'menu',
        action: 'remove',
        label: 'Remove from my followers',
      });
    });

    it('returns block-in-advance action when they do not follow me and are not removed', () => {
      expect(menuFor(profileWith({ followsMe: false, isRemoved: false }))).toEqual({
        kind: 'menu',
        action: 'block',
        label: "Don't let them follow me",
      });
    });
  });

  describe('feedText', () => {
    const base = { id: 'item-1', at: '2026-12-24T10:00:00.000Z', person: socialMaya };

    it('formats sessions with focus minutes and topic', () => {
      const res = feedText({
        ...base,
        kind: 'sessions',
        studyMinutes: 52,
        focusMinutes: 25,
        topic: { id: 't1', name: 'Graphs' },
      });
      expect(res).toEqual({
        kind: 'sessions',
        headline: 'Maya Chen studied for 52 min, 25 min of it focused.',
        topicLine: 'Topic: Graphs',
      });
    });

    it('omits focus part when focusMinutes is 0 and topicLine when topic is null', () => {
      const res = feedText({
        ...base,
        kind: 'sessions',
        studyMinutes: 52,
        focusMinutes: 0,
        topic: null,
      });
      expect(res).toEqual({
        kind: 'sessions',
        headline: 'Maya Chen studied for 52 min.',
        topicLine: null,
      });
    });

    it('formats singular and plural goals', () => {
      expect(feedText({ ...base, kind: 'goals', count: 1 })).toEqual({
        kind: 'goals',
        headline: 'Maya Chen reached 1 goal in a session.',
      });
      expect(feedText({ ...base, kind: 'goals', count: 3 })).toEqual({
        kind: 'goals',
        headline: 'Maya Chen reached 3 goals in a session.',
      });
    });

    it('formats achievements with rarity', () => {
      expect(
        feedText({
          ...base,
          kind: 'achievements',
          code: 'first_focus',
          name: 'First Focus',
          rarity: 'rare',
        }),
      ).toEqual({
        kind: 'achievements',
        headline: 'Maya Chen earned First Focus.',
        rarity: 'rare',
      });
    });

    it('formats notes with a public note', () => {
      expect(
        feedText({
          ...base,
          kind: 'notes',
          note: fixtureFeedNote,
          post: null,
        }),
      ).toEqual({
        kind: 'notes_note',
        headline: 'Maya Chen pinned a note.',
        note: fixtureFeedNote,
      });
    });

    it('formats notes with a post', () => {
      const post = {
        id: 'post-1',
        title: 'Graph notes',
        excerpt: 'BFS visits level by level.',
        author: socialMaya,
        publishedAt: '2026-12-24T09:00:00.000Z',
        editedAt: null,
        helpfulCount: 2,
        isCovered: false,
      };
      expect(
        feedText({
          ...base,
          kind: 'notes',
          note: null,
          post,
        }),
      ).toEqual({
        kind: 'notes_post',
        headline: 'Maya Chen published a post.',
        post,
      });
    });

    it('returns null for an unknown feed kind or empty notes item', () => {
      const unknownItem = { ...base, kind: 'future_kind' } as unknown as SocialFeedItem;
      expect(feedText(unknownItem)).toBeNull();
      const emptyNotes = {
        ...base,
        kind: 'notes',
        note: null,
        post: null,
      } as unknown as SocialFeedItem;
      expect(feedText(emptyNotes)).toBeNull();
    });
  });

  describe('reasonTexts', () => {
    function buddy(
      topics: string[],
      level: StudyLevel | null = null,
      dayPart: DayPart | null = null,
    ): Pick<Buddy, 'topics' | 'level' | 'dayPart'> {
      return {
        topics: topics.map((name, i) => ({ id: `t-${i}`, name })),
        level,
        dayPart,
      };
    }

    it('formats one, two, and three topics', () => {
      expect(reasonTexts(buddy(['Graphs']))).toEqual(['You both study Graphs.']);
      expect(reasonTexts(buddy(['Graphs', 'SQL']))).toEqual(['You both study Graphs and SQL.']);
      expect(reasonTexts(buddy(['Graphs', 'SQL', 'OS']))).toEqual([
        'You both study Graphs, SQL and OS.',
      ]);
    });

    it('formats each study level when present', () => {
      expect(reasonTexts(buddy(['Graphs'], 'beginner', null))).toContain(
        'You are both at beginner level.',
      );
      expect(reasonTexts(buddy(['Graphs'], 'intermediate', null))).toContain(
        'You are both at intermediate level.',
      );
      expect(reasonTexts(buddy(['Graphs'], 'advanced', null))).toContain(
        'You are both at advanced level.',
      );
    });

    it('formats each day part when present', () => {
      expect(reasonTexts(buddy(['Graphs'], null, 'morning'))).toContain(
        'You both usually study in the morning.',
      );
      expect(reasonTexts(buddy(['Graphs'], null, 'afternoon'))).toContain(
        'You both usually study in the afternoon.',
      );
      expect(reasonTexts(buddy(['Graphs'], null, 'evening'))).toContain(
        'You both usually study in the evening.',
      );
      expect(reasonTexts(buddy(['Graphs'], null, 'night'))).toContain(
        'You both usually study at night.',
      );
    });

    it('omits null level and dayPart', () => {
      expect(reasonTexts(buddy(['Graphs', 'SQL'], null, null))).toEqual([
        'You both study Graphs and SQL.',
      ]);
    });
  });

  describe('emptySuggestions', () => {
    it('maps off, not_sharing, no_topics, and none with and without nextAt', () => {
      expect(emptySuggestions('off', null)).toEqual({
        text: 'Suggestions are off. Switch them on to find people who study the same.',
        actionLabel: 'What I share',
        actionTo: '/settings#sharing',
        nextLine: null,
      });

      expect(emptySuggestions('not_sharing', null)).toEqual({
        text: 'Share at least one thing first. Otherwise nobody you are suggested to could follow you.',
        actionLabel: 'What I share',
        actionTo: '/settings#sharing',
        nextLine: null,
      });

      expect(emptySuggestions('no_topics', null)).toEqual({
        text: 'Choose what you study first. Suggestions are people with the same topics.',
        actionLabel: 'Choose topics',
        actionTo: '/settings',
        nextLine: null,
      });

      const noneWithout = emptySuggestions('none', null);
      expect(noneWithout).toEqual({
        text: 'Nobody to suggest right now.',
        actionLabel: null,
        actionTo: null,
        nextLine: null,
      });

      const noneWith = emptySuggestions('none', '2026-12-31T00:00:00.000Z');
      expect(noneWith.text).toBe('Nobody to suggest right now.');
      expect(noneWith.actionLabel).toBeNull();
      expect(noneWith.nextLine).toMatch(/^New suggestions from .+\.$/);
    });
  });
});
