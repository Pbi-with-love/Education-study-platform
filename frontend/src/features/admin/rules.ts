import type { AdminAction, AdminReport, AdminUser } from '@nexus/contracts';

export type ReportAction = 'resolve' | 'dismiss' | 'hide' | 'restore' | 'suspend' | 'look' | 'closeRoom';
export type PersonAction = 'suspend' | 'change' | 'lift' | 'grant' | 'revoke';

const KINDS: Readonly<Partial<Record<string, string>>> = {
  message: 'Message',
  question: 'Question',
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
