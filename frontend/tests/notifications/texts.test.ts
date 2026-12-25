import { describe, expect, it } from 'vitest';
import type { Notification, NotificationType } from '@nexus/contracts';
import {
  describeNotification,
  formatRelativeTime,
  NOTIFICATION_SETTING_ITEMS,
} from '../../src/features/notifications/texts';
import { makeNotification } from '../helpers/notifications';

const ROOM = { id: 'room-1', slug: 'dsa-graph-sprint', title: 'DSA Graph Sprint' };
const GROUP = { id: 'group-1', name: 'Graph Crew', icon: 'book' as const, color: 'teal' as const };
const ACTOR = { userId: 'user-2', username: 'sam', displayName: 'Sam Rivera', avatarUrl: null };

describe('describeNotification', () => {
  it('formats mention in a room, in a group, with deleted actor, and without place', () => {
    const inRoom = describeNotification(
      makeNotification({ type: 'mention', actor: ACTOR, room: ROOM, group: null }),
    );
    expect(inRoom).toEqual({
      text: 'Sam Rivera mentioned you in DSA Graph Sprint.',
      href: '/rooms/dsa-graph-sprint',
      icon: 'mention',
      toast: true,
    });

    const inGroup = describeNotification(
      makeNotification({ type: 'mention', actor: ACTOR, room: null, group: GROUP }),
    );
    expect(inGroup).toEqual({
      text: 'Sam Rivera mentioned you in Graph Crew.',
      href: '/groups/group-1',
      icon: 'mention',
      toast: true,
    });

    const deletedActor = describeNotification(
      makeNotification({ type: 'mention', actor: null, room: ROOM, group: null }),
    );
    expect(deletedActor.text).toBe('Deleted user mentioned you in DSA Graph Sprint.');
    expect(deletedActor.href).toBe('/rooms/dsa-graph-sprint');
    expect(deletedActor.toast).toBe(true);

    const noPlace = describeNotification(
      makeNotification({ type: 'mention', actor: ACTOR, room: null, group: null }),
    );
    expect(noPlace.text).toBe('Sam Rivera mentioned you in a place you can no longer open.');
    expect(noPlace.href).toBeNull();
    expect(noPlace.toast).toBe(true);
  });

  it('formats question_answered with toast disabled for privacy', () => {
    const inRoom = describeNotification(
      makeNotification({ type: 'question_answered', actor: ACTOR, room: ROOM, group: null }),
    );
    expect(inRoom).toEqual({
      text: 'Sam Rivera answered your question in DSA Graph Sprint.',
      href: '/rooms/dsa-graph-sprint',
      icon: 'question_answered',
      toast: false,
    });

    const deletedActor = describeNotification(
      makeNotification({ type: 'question_answered', actor: null, room: ROOM, group: null }),
    );
    expect(deletedActor.text).toBe('Deleted user answered your question in DSA Graph Sprint.');
    expect(deletedActor.toast).toBe(false);

    const noPlace = describeNotification(
      makeNotification({ type: 'question_answered', actor: ACTOR, room: null, group: null }),
    );
    expect(noPlace.text).toBe(
      'Sam Rivera answered your question in a place you can no longer open.',
    );
    expect(noPlace.href).toBeNull();
    expect(noPlace.toast).toBe(false);
  });

  it('formats answer_accepted and never uses actor even if one is sent', () => {
    const withActor = describeNotification(
      makeNotification({ type: 'answer_accepted', actor: ACTOR, room: ROOM, group: null }),
    );
    expect(withActor).toEqual({
      text: 'Your answer was accepted in DSA Graph Sprint.',
      href: '/rooms/dsa-graph-sprint',
      icon: 'answer_accepted',
      toast: true,
    });
    expect(withActor.text).not.toContain('Sam');
    expect(withActor.text).not.toContain('Deleted user');

    const withoutActor = describeNotification(
      makeNotification({ type: 'answer_accepted', actor: null, room: ROOM, group: null }),
    );
    expect(withoutActor.text).toBe('Your answer was accepted in DSA Graph Sprint.');

    const noPlace = describeNotification(
      makeNotification({ type: 'answer_accepted', actor: ACTOR, room: null, group: null }),
    );
    expect(noPlace.text).toBe('Your answer was accepted in a place you can no longer open.');
    expect(noPlace.href).toBeNull();
    expect(noPlace.toast).toBe(true);
  });

  it('formats group_session_started with group + room, group only, deleted actor, and neither', () => {
    const withRoom = describeNotification(
      makeNotification({ type: 'group_session_started', actor: ACTOR, room: ROOM, group: GROUP }),
    );
    expect(withRoom).toEqual({
      text: 'Sam Rivera started studying in Graph Crew.',
      href: '/rooms/dsa-graph-sprint',
      icon: 'group_session_started',
      toast: true,
    });

    const roomGone = describeNotification(
      makeNotification({ type: 'group_session_started', actor: ACTOR, room: null, group: GROUP }),
    );
    expect(roomGone.text).toBe('Sam Rivera started studying in Graph Crew.');
    expect(roomGone.href).toBeNull();

    const deletedActor = describeNotification(
      makeNotification({ type: 'group_session_started', actor: null, room: ROOM, group: GROUP }),
    );
    expect(deletedActor.text).toBe('Deleted user started studying in Graph Crew.');

    const neither = describeNotification(
      makeNotification({ type: 'group_session_started', actor: ACTOR, room: null, group: null }),
    );
    expect(neither.text).toBe(
      'Sam Rivera started studying in a place you can no longer open.',
    );
    expect(neither.href).toBeNull();
  });

  it('formats group_invited with group, deleted actor, and without place', () => {
    const withGroup = describeNotification(
      makeNotification({ type: 'group_invited', actor: ACTOR, room: null, group: GROUP }),
    );
    expect(withGroup).toEqual({
      text: 'Sam Rivera invited you to Graph Crew.',
      href: '/groups',
      icon: 'group_invited',
      toast: true,
    });

    const deletedActor = describeNotification(
      makeNotification({ type: 'group_invited', actor: null, room: null, group: GROUP }),
    );
    expect(deletedActor.text).toBe('Deleted user invited you to Graph Crew.');

    const noPlace = describeNotification(
      makeNotification({ type: 'group_invited', actor: ACTOR, room: null, group: null }),
    );
    expect(noPlace.text).toContain('in a place you can no longer open');
    expect(noPlace.href).toBeNull();
  });

  it('describes note_public_asked with exact text, route and toast, and falls back for future unknown types', () => {
    const noteAsked = describeNotification(
      makeNotification({ type: 'note_public_asked', actor: ACTOR, room: null, group: null, noteId: 'note-1' }),
    );
    expect(noteAsked).toEqual({
      text: 'Sam Rivera asks to make your words public.',
      href: '/notes?tab=about-me',
      icon: 'note_public_asked',
      toast: true,
    });

    const deletedActor = describeNotification(
      makeNotification({ type: 'note_public_asked', actor: null, room: null, group: null, noteId: 'note-1' }),
    );
    expect(deletedActor).toEqual({
      text: 'Deleted user asks to make your words public.',
      href: '/notes?tab=about-me',
      icon: 'note_public_asked',
      toast: true,
    });

    const boardAnswered = describeNotification(
      makeNotification({
        type: 'board_question_answered',
        actor: ACTOR,
        room: null,
        group: null,
        boardQuestionId: 'q-board-1',
      }),
    );
    expect(boardAnswered).toEqual({
      text: 'Sam Rivera answered your question on the board.',
      href: '/board/q-board-1',
      icon: 'question_answered',
      toast: false,
    });

    const futureType: Notification = {
      ...makeNotification({ actor: ACTOR, room: ROOM, group: GROUP }),
      type: 'future_unknown_type' as NotificationType,
    };
    const future = describeNotification(futureType);
    expect(future).toEqual({
      text: 'Something new for you.',
      href: null,
      icon: 'unknown',
      toast: false,
    });
  });

  it('lists the seven notification setting types with exact labels', () => {
    expect(NOTIFICATION_SETTING_ITEMS).toEqual([
      { type: 'mention', label: 'Someone mentions me' },
      { type: 'question_answered', label: 'Someone answers my question' },
      { type: 'answer_accepted', label: 'My answer is accepted' },
      { type: 'group_session_started', label: 'A group of mine starts studying' },
      { type: 'group_invited', label: 'Someone invites me to a group' },
      { type: 'note_public_asked', label: 'Someone asks to make my words public' },
      { type: 'board_question_answered', label: 'Someone answers my question on the board' },
    ]);
  });

  it('formats relative time with a full date title', () => {
    const now = Date.parse('2026-12-25T06:10:00.000Z');
    const fiveMin = formatRelativeTime('2026-12-25T06:05:00.000Z', now);
    expect(fiveMin.label).toBe('5 min ago');
    expect(fiveMin.title.length).toBeGreaterThan(8);

    const justNow = formatRelativeTime('2026-12-25T06:09:45.000Z', now);
    expect(justNow.label).toBe('Just now');

    const twoHours = formatRelativeTime('2026-12-25T04:10:00.000Z', now);
    expect(twoHours.label).toBe('2 hr ago');

    const threeDays = formatRelativeTime('2026-12-22T06:10:00.000Z', now);
    expect(threeDays.label).toBe('3 days ago');
  });
});
