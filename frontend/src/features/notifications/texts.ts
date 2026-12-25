import type { Notification, NotificationType } from '@nexus/contracts';

export type NotificationIconName =
  | 'mention'
  | 'question_answered'
  | 'answer_accepted'
  | 'group_session_started'
  | 'group_invited'
  | 'note_public_asked'
  | 'unknown';

export interface NotificationPresentation {
  text: string;
  href: string | null;
  icon: NotificationIconName;
  toast: boolean;
}

const UNKNOWN_PRESENTATION: NotificationPresentation = {
  text: 'Something new for you.',
  href: null,
  icon: 'unknown',
  toast: false,
};

function getActorName(notification: Notification): string {
  return notification.actor ? notification.actor.displayName : 'Deleted user';
}

function roomHref(slug: string): string {
  return `/rooms/${encodeURIComponent(slug)}`;
}

function groupHref(id: string): string {
  return `/groups/${encodeURIComponent(id)}`;
}

function formatMention(notification: Notification): NotificationPresentation {
  const actorName = getActorName(notification);
  if (notification.room) {
    return {
      text: `${actorName} mentioned you in ${notification.room.title}.`,
      href: roomHref(notification.room.slug),
      icon: 'mention',
      toast: true,
    };
  }
  if (notification.group) {
    return {
      text: `${actorName} mentioned you in ${notification.group.name}.`,
      href: groupHref(notification.group.id),
      icon: 'mention',
      toast: true,
    };
  }
  return {
    text: `${actorName} mentioned you in a place you can no longer open.`,
    href: null,
    icon: 'mention',
    toast: true,
  };
}

function formatQuestionAnswered(notification: Notification): NotificationPresentation {
  const actorName = getActorName(notification);
  if (notification.room) {
    return {
      text: `${actorName} answered your question in ${notification.room.title}.`,
      href: roomHref(notification.room.slug),
      icon: 'question_answered',
      toast: false,
    };
  }
  return {
    text: `${actorName} answered your question in a place you can no longer open.`,
    href: null,
    icon: 'question_answered',
    toast: false,
  };
}

function formatAnswerAccepted(notification: Notification): NotificationPresentation {
  // Never mention the actor for answer_accepted, even if one was sent.
  if (notification.room) {
    return {
      text: `Your answer was accepted in ${notification.room.title}.`,
      href: roomHref(notification.room.slug),
      icon: 'answer_accepted',
      toast: true,
    };
  }
  return {
    text: 'Your answer was accepted in a place you can no longer open.',
    href: null,
    icon: 'answer_accepted',
    toast: true,
  };
}

function formatGroupSessionStarted(notification: Notification): NotificationPresentation {
  const actorName = getActorName(notification);
  if (notification.group) {
    return {
      text: `${actorName} started studying in ${notification.group.name}.`,
      href: notification.room ? roomHref(notification.room.slug) : null,
      icon: 'group_session_started',
      toast: true,
    };
  }
  return {
    text: `${actorName} started studying in a place you can no longer open.`,
    href: null,
    icon: 'group_session_started',
    toast: true,
  };
}

function formatGroupInvited(notification: Notification): NotificationPresentation {
  const actorName = getActorName(notification);
  if (notification.group) {
    return {
      text: `${actorName} invited you to ${notification.group.name}.`,
      href: '/groups',
      icon: 'group_invited',
      toast: true,
    };
  }
  return {
    text: `${actorName} invited you in a place you can no longer open.`,
    href: null,
    icon: 'group_invited',
    toast: true,
  };
}

function formatNotePublicAsked(notification: Notification): NotificationPresentation {
  const actorName = getActorName(notification);
  return {
    text: `${actorName} asks to make your words public.`,
    href: '/notes?tab=about-me',
    icon: 'note_public_asked',
    toast: true,
  };
}

function formatBoardQuestionAnswered(notification: Notification): NotificationPresentation {
  const actorName = getActorName(notification);
  return {
    text: `${actorName} answered your question on the board.`,
    href: notification.boardQuestionId
      ? `/board/${encodeURIComponent(notification.boardQuestionId)}`
      : null,
    icon: 'question_answered',
    toast: false,
  };
}

const NOTIFICATION_PRESENTERS: Partial<
  Record<NotificationType, (notification: Notification) => NotificationPresentation>
> = {
  mention: formatMention,
  question_answered: formatQuestionAnswered,
  answer_accepted: formatAnswerAccepted,
  group_session_started: formatGroupSessionStarted,
  group_invited: formatGroupInvited,
  note_public_asked: formatNotePublicAsked,
  board_question_answered: formatBoardQuestionAnswered,
};

export function describeNotification(notification: Notification): NotificationPresentation {
  const present = NOTIFICATION_PRESENTERS[notification.type];
  return present ? present(notification) : UNKNOWN_PRESENTATION;
}

export const NOTIFICATION_SETTING_ITEMS = [
  { type: 'mention', label: 'Someone mentions me' },
  { type: 'question_answered', label: 'Someone answers my question' },
  { type: 'answer_accepted', label: 'My answer is accepted' },
  { type: 'group_session_started', label: 'A group of mine starts studying' },
  { type: 'group_invited', label: 'Someone invites me to a group' },
  { type: 'note_public_asked', label: 'Someone asks to make my words public' },
  { type: 'board_question_answered', label: 'Someone answers my question on the board' },
] as const satisfies readonly { readonly type: NotificationType; readonly label: string }[];

const FULL_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function formatRelativeTime(
  isoDate: string,
  nowMs = Date.now(),
): { label: string; title: string } {
  const dateMs = Date.parse(isoDate);
  if (Number.isNaN(dateMs)) {
    return { label: isoDate, title: isoDate };
  }

  const title = FULL_DATE_FORMATTER.format(new Date(dateMs));
  const diffMs = Math.max(0, nowMs - dateMs);

  if (diffMs < MINUTE_MS) {
    return { label: 'Just now', title };
  }
  if (diffMs < HOUR_MS) {
    return { label: `${Math.floor(diffMs / MINUTE_MS)} min ago`, title };
  }
  if (diffMs < DAY_MS) {
    return { label: `${Math.floor(diffMs / HOUR_MS)} hr ago`, title };
  }
  const days = Math.floor(diffMs / DAY_MS);
  return { label: days === 1 ? '1 day ago' : `${days} days ago`, title };
}
