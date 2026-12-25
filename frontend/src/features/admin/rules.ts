import type { AdminAction, AdminReport, AdminUser } from '@nexus/contracts';

export type ReportAction = 'resolve' | 'dismiss' | 'hide' | 'restore' | 'suspend' | 'look' | 'closeRoom';
export type PersonAction = 'suspend' | 'change' | 'lift' | 'grant' | 'revoke';

const KINDS: Readonly<Partial<Record<string, string>>> = {
  message: 'Message',
  question: 'Question',
  board_question: 'Board question',
  board_answer: 'Board answer',
  post: 'Post',
  user: 'Person',
};

const CONTENT_STATES = {
  visible: 'Still visible',
  hidden: 'Hidden by an admin',
  gone: 'Deleted',
} as const;

const ACTIONS: Readonly<Partial<Record<string, string>>> = {
  'role.grant': 'Made an admin',
  'role.revoke': 'Took the admin role away',
  'report.resolve': 'Resolved a report',
  'report.dismiss': 'Dismissed a report',
  'content.hide': 'Hid a text',
  'content.restore': 'Restored a text',
  'room.close': 'Closed a room',
  'user.suspend': 'Suspended a person',
  'user.lift': 'Lifted a suspension',
  'room.enter': 'Looked into a room',
};

const TARGETS: Readonly<Partial<Record<string, string>>> = {
  room: 'Room',
  report: 'Report',
  message: 'Message',
  question: 'Question',
  board_question: 'Question',
  board_answer: 'Answer',
  post: 'Post',
};

// `Object.hasOwn`: a new server value such as "toString" must fall back too.
const word = (table: Readonly<Partial<Record<string, string>>>, key: string, fallback: string) =>
  (Object.hasOwn(table, key) && table[key]) || fallback;

export function reportActions(report: AdminReport): ReportAction[] {
  const actions: ReportAction[] = [];
  if (report.status === 'open') actions.push('resolve', 'dismiss');
  if (report.contentState === 'visible') actions.push('hide');
  if (report.contentState === 'hidden') actions.push('restore');
  // Nothing may lead from an anonymous question to the person who asked.
  if (report.reportedUser && !report.isAnonymous) actions.push('suspend');
  if (report.room?.status === 'active') actions.push('look', 'closeRoom');
  return actions;
}

export function personActions(user: AdminUser, myUserId: string): PersonAction[] {
  if (user.role === 'admin') return ['revoke'];
  if (user.person.userId === myUserId) return [];
  return user.suspension ? ['change', 'lift'] : ['suspend', 'grant'];
}

export const kindText = (type: string) => word(KINDS, type, 'Text');

export const contentStateText = (state: AdminReport['contentState']) =>
  state ? CONTENT_STATES[state] : null;

export function reportedText(report: AdminReport): string {
  if (report.isAnonymous) {
    return 'Anonymous question. The person who asked is not shown, to admins either.';
  }
  return report.reportedUser?.displayName ?? 'Deleted account';
}

export const actionText = (action: string) => word(ACTIONS, action, action);

export function targetText({ targetType, targetId, targetUser }: AdminAction): string {
  if (targetUser) return `${targetUser.displayName} (@${targetUser.username})`;
  // Never "Deleted account" for a text: it may be an anonymous one.
  if (targetType === 'user') return 'Deleted account';
  const kind = word(TARGETS, targetType, 'Text');
  return targetId ? `${kind} ${targetId.slice(0, 8)}` : kind;
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(iso),
  );
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export const suspensionText = ({ until }: { until: string | null }) =>
  until ? `Suspended until ${formatDateTime(until)}` : 'Suspended until an admin lifts it';

export const suspensionEnd = (days: number | null, now: number) =>
  days === null ? null : new Date(now + days * 86_400_000).toISOString();

export const roomHref = (slug: string) => `/rooms/${encodeURIComponent(slug)}`;

// Decided from the string, without measuring the page.
export const isLongText = (text: string) => text.length > 400 || text.split('\n').length > 6;

export function uniqueBy<T>(items: T[], idOf: (item: T) => string): T[] {
  return [...new Map(items.map((item) => [idOf(item), item])).values()];
}

export const CLOSE_ROOM = {
  success: 'The room is closed.',
  closeOn: { ROOM_CLOSED: 'This room is closed already.', ROOM_NOT_FOUND: 'We could not find this room.' },
  alsoRooms: true,
};

export type TextCommand = 'resolve' | 'dismiss' | 'hide' | 'restore';

const REPORT_GONE = 'This report is no longer there.';
const TEXT_GONE = 'This text has been deleted.';
const HANDLED = {
  REPORT_HANDLED: 'Another admin has already handled this report.',
  REPORT_NOT_FOUND: REPORT_GONE,
};
const CONTENT_REFUSALS = {
  REPORT_NOT_FOUND: REPORT_GONE,
  MESSAGE_NOT_FOUND: TEXT_GONE,
  QUESTION_NOT_FOUND: TEXT_GONE,
  ANSWER_NOT_FOUND: TEXT_GONE,
  POST_NOT_FOUND: TEXT_GONE,
};
const FINAL = 'This is final. The text stays as it is.';

/** The words of a command on a report, and what its answers lead to. */
export const REPORT_COMMANDS = {
  resolve: {
    button: 'Resolve', subject: 'Resolve report', title: 'Resolve this report?', text: [FINAL],
    label: 'Note', confirmLabel: 'Resolve', busyLabel: 'Resolving...', destructive: false,
    command: { success: 'Report resolved.', closeOn: HANDLED },
  },
  dismiss: {
    button: 'Dismiss', subject: 'Dismiss report', title: 'Dismiss this report?', text: [FINAL],
    label: 'Note', confirmLabel: 'Dismiss', busyLabel: 'Dismissing...', destructive: false,
    command: { success: 'Report dismissed.', closeOn: HANDLED },
  },
  hide: {
    button: 'Hide text', subject: 'Hide text', title: 'Hide this text?',
    text: ['For everyone it looks deleted. Nobody is told who did it.'],
    label: 'Reason', confirmLabel: 'Hide text', busyLabel: 'Hiding...', destructive: true,
    command: { success: 'The text is hidden.', closeOn: CONTENT_REFUSALS, alsoRooms: true },
  },
  restore: {
    button: 'Restore text', subject: 'Restore text', title: 'Restore this text?',
    text: ['It is back for everyone the next time they load it.'],
    label: 'Reason', confirmLabel: 'Restore text', busyLabel: 'Restoring...', destructive: false,
    command: { success: 'The text is back.', closeOn: CONTENT_REFUSALS, alsoRooms: true },
  },
} as const;

export const QUESTION_HIDE_WARNING =
  'If you restore it later, its votes, its accepted answer and the links to its answers are gone.';

export const BOARD_QUESTION_HIDE_WARNING = 'Its answers are hidden with it.';

export const BOARD_ANSWER_HIDE_WARNING =
  'If you restore it later, it is not the accepted one any more.';

export function hideWarningFor(targetType: AdminReport['targetType'] | undefined): string | null {
  if (targetType === 'question') return QUESTION_HIDE_WARNING;
  if (targetType === 'board_question') return BOARD_QUESTION_HIDE_WARNING;
  if (targetType === 'board_answer') return BOARD_ANSWER_HIDE_WARNING;
  return null;
}

export const suspendCommand = (name: string, isChange: boolean) => ({
  success: isChange ? 'The suspension was changed.' : `${name} is suspended.`,
  texts: { INVALID_TARGET: "Admins can't be suspended. Take the role away first." },
  closeOn: { REPORT_NOT_FOUND: REPORT_GONE, USER_NOT_FOUND: 'This account no longer exists.' },
});

export type RoleCommand = 'grant' | 'revoke' | 'lift';

/** The words of a command on a person, and what its answers lead to. */
export function personCommand(action: RoleCommand, name: string, isMe: boolean) {
  const closeOn = { USER_NOT_FOUND: 'This account no longer exists.' };
  if (action === 'grant') {
    return {
      title: `Make ${name} an admin?`,
      text: ['They can read every report, look into every room, suspend people and make other admins.'],
      confirmLabel: 'Make admin',
      busyLabel: 'Saving...',
      destructive: false,
      command: {
        success: `${name} is an admin now.`,
        texts: { INVALID_STATE: "A suspended account can't become an admin. Lift the suspension first." },
        closeOn,
      },
    };
  }
  if (action === 'revoke') {
    return {
      title: isMe ? 'Give up your admin role?' : `Take the admin role from ${name}?`,
      text: [],
      confirmLabel: 'Take role away',
      busyLabel: 'Saving...',
      destructive: true,
      command: {
        success: `${name} is no longer an admin.`,
        texts: { LAST_ADMIN: 'This is the only admin. Make someone else an admin first.' },
        closeOn,
      },
    };
  }
  return {
    title: `Lift the suspension of ${name}?`,
    text: [],
    confirmLabel: 'Lift suspension',
    busyLabel: 'Lifting...',
    destructive: false,
    command: { success: `${name} can use Nexus again.`, closeOn },
  };
}
