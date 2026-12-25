import React from 'react';
import { LoaderCircle } from 'lucide-react';
import type { Notification } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { NotificationRow } from './NotificationRow';

interface NotificationListProps {
  notifications: Notification[];
  highlightedIds: Set<string>;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  isFetchingNextPage: boolean;
  hasNextPage: boolean;
  onRetry: () => void;
  onLoadMore: () => void;
  onNavigate: () => void;
}

export const NotificationList: React.FC<NotificationListProps> = ({
  notifications,
  highlightedIds,
  isLoading,
  isError,
  isFetching,
  isFetchingNextPage,
  hasNextPage,
  onRetry,
  onLoadMore,
  onNavigate,
}) => {
  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <LoaderCircle
          className="animate-spin text-primary"
          size={24}
          aria-label="Loading notifications"
        />
      </div>
    );
  }

  if (isError && notifications.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-sm text-fg-muted">Could not load this. Try again.</p>
        <Button type="button" variant="secondary" onClick={onRetry} disabled={isFetching}>
          Try again
        </Button>
      </div>
    );
  }

  if (notifications.length === 0) {
    return (
      <div className="flex items-center justify-center p-8 text-center">
        <p className="text-sm text-fg-muted">
          Nothing yet. You see it here when someone mentions you, answers you or invites you.
        </p>
      </div>
    );
  }

  return (
    <div>
      <ul className="divide-y divide-line">
        {notifications.map((notification) => (
          <li key={notification.id}>
            <NotificationRow
              notification={notification}
              isNew={highlightedIds.has(notification.id)}
              onNavigate={onNavigate}
            />
          </li>
        ))}
      </ul>
      {hasNextPage && (
        <div className="p-4 border-t border-line flex justify-center">
          <Button
            type="button"
            variant="secondary"
            onClick={onLoadMore}
            disabled={isFetchingNextPage}
            className="w-full min-h-11"
          >
            Load more
          </Button>
        </div>
      )}
    </div>
  );
};
