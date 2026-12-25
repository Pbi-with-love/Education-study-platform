import React from 'react';
import { Link } from 'react-router';
import {
  AtSign,
  Bell,
  Bookmark,
  CheckCircle2,
  MessageSquare,
  UserPlus,
  Video,
  type LucideIcon,
} from 'lucide-react';
import type { Notification } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { describeNotification, formatRelativeTime, type NotificationIconName } from './texts';

export const NOTIFICATION_ICON_MAP: Record<NotificationIconName, LucideIcon> = {
  mention: AtSign,
  question_answered: MessageSquare,
  answer_accepted: CheckCircle2,
  group_session_started: Video,
  group_invited: UserPlus,
  note_public_asked: Bookmark,
  unknown: Bell,
};

interface NotificationRowProps {
  notification: Notification;
  isNew: boolean;
  onNavigate: () => void;
}

export const NotificationRow: React.FC<NotificationRowProps> = ({
  notification,
  isNew,
  onNavigate,
}) => {
  const { text, href, icon } = describeNotification(notification);
  const time = formatRelativeTime(notification.createdAt);
  const Icon = NOTIFICATION_ICON_MAP[icon];

  const body = (
    <>
      <Icon size={20} aria-hidden="true" className="shrink-0 text-fg-muted" />
      <div className="min-w-0 flex-1 flex flex-col gap-1">
        <p className="text-sm text-fg break-words">{text}</p>
        <div className="flex items-center gap-2">
          <time
            dateTime={notification.createdAt}
            title={time.title}
            className="text-xs text-fg-subtle tabular-nums"
          >
            {time.label}
          </time>
          {isNew && <Badge variant="primary">New</Badge>}
        </div>
      </div>
    </>
  );

  if (href !== null) {
    return (
      <Link
        to={href}
        onClick={onNavigate}
        className="flex items-start gap-3 min-h-11 px-4 sm:px-6 py-3 text-left enabled:hover:bg-surface-2 hover:bg-surface-2 active:bg-surface-3 focus-visible:outline-2 focus-visible:outline-focus"
      >
        {body}
      </Link>
    );
  }

  return <div className="flex items-start gap-3 min-h-11 px-4 sm:px-6 py-3">{body}</div>;
};
