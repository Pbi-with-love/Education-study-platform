import React, { useState } from 'react';
import { Link } from 'react-router';
import { Bell } from 'lucide-react';
import { Button } from '../../components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '../../components/ui/sheet';
import { NotificationList } from './NotificationList';
import { useNotifications } from './useNotifications';

export const NotificationBell: React.FC = () => {
  const [open, setOpen] = useState(false);
  const {
    notifications,
    unread,
    hasUnreadBeyondLoaded,
    highlightedIds,
    isLoading,
    isError,
    isFetching,
    isFetchingNextPage,
    hasNextPage,
    isMarkingAll,
    refetch,
    fetchNextPage,
    markAllAsRead,
  } = useNotifications({ open });

  const bellLabel =
    typeof unread === 'number' && unread > 0
      ? `Notifications, ${unread} unread`
      : 'Notifications';

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={bellLabel}
          title={bellLabel}
          className="relative"
        >
          <Bell size={20} aria-hidden="true" />
          {typeof unread === 'number' && unread > 0 && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-0 right-0 inline-flex min-w-5 h-5 px-1 items-center justify-center rounded-full bg-primary text-primary-ink text-xs font-bold tabular-nums leading-4"
            >
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full sm:max-w-md p-0 gap-0 overflow-hidden">
        <div className="px-4 sm:px-6 pt-4 pb-3 border-b border-line pr-16">
          <SheetTitle>Notifications</SheetTitle>
          <SheetDescription className="sr-only">Your recent notifications</SheetDescription>
        </div>
        <div className="px-4 sm:px-6 py-2 border-b border-line flex items-center justify-between gap-2">
          <Link
            to="/settings#notifications"
            onClick={() => setOpen(false)}
            className="inline-flex items-center min-h-11 px-2 rounded-xl text-sm font-bold text-primary hover:bg-surface-2 active:bg-surface-3"
          >
            Notification settings
          </Link>
          {hasUnreadBeyondLoaded && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => void markAllAsRead()}
              disabled={isMarkingAll}
            >
              Mark all as read
            </Button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <NotificationList
            notifications={notifications}
            highlightedIds={highlightedIds}
            isLoading={isLoading}
            isError={isError}
            isFetching={isFetching}
            isFetchingNextPage={isFetchingNextPage}
            hasNextPage={hasNextPage}
            onRetry={() => void refetch()}
            onLoadMore={() => void fetchNextPage()}
            onNavigate={() => setOpen(false)}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
};
