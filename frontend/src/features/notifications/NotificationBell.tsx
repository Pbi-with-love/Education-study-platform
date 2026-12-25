import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Bell } from 'lucide-react';
import type { Notification } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '../../components/ui/sheet';
import { useNotice } from '../live';
import { NotificationList } from './NotificationList';
import { NotificationToast } from './NotificationToast';
import { describeNotification } from './texts';
import { useNotifications } from './useNotifications';

function normalizePathname(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
}

export const NotificationBell: React.FC = () => {
  const [open, setOpen] = useState(false);
  const openRef = useRef(open);
  openRef.current = open;

  const location = useLocation();
  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;

  const navigate = useNavigate();
  const showNotice = useNotice();
  const activeToastIdsRef = useRef<Set<string | number>>(new Set());
  const isNotificationReadRef = useRef<(id: string) => boolean>(() => false);

  const dismissNotificationToasts = useCallback(() => {
    for (const id of activeToastIdsRef.current) {
      toast.dismiss(id);
    }
    activeToastIdsRef.current.clear();
  }, []);

  useEffect(() => {
    if (open) {
      dismissNotificationToasts();
    }
  }, [dismissNotificationToasts, open]);

  useEffect(() => dismissNotificationToasts, [dismissNotificationToasts]);

  const shouldSuppressToast = useCallback((href: string | null): boolean => {
    if (openRef.current) return true;
    return (
      href !== null &&
      normalizePathname(pathnameRef.current) === normalizePathname(href) &&
      document.visibilityState === 'visible'
    );
  }, []);

  const handleLiveNotification = useCallback(
    (notification: Notification) => {
      const info = describeNotification(notification);
      if (!info.toast) return;
      const href = info.href;
      if (shouldSuppressToast(href)) return;

      showNotice(() => {
        if (shouldSuppressToast(href) || isNotificationReadRef.current(notification.id)) {
          return;
        }
        const id = toast.custom(
          (toastId) => (
            <NotificationToast
              icon={info.icon}
              text={info.text}
              onOpen={
                href
                  ? () => {
                      activeToastIdsRef.current.delete(toastId);
                      toast.dismiss(toastId);
                      void navigate(href);
                    }
                  : undefined
              }
            />
          ),
          {
            duration: 6000,
            onDismiss: () => {
              activeToastIdsRef.current.delete(id);
            },
            onAutoClose: () => {
              activeToastIdsRef.current.delete(id);
            },
          },
        );
        activeToastIdsRef.current.add(id);
      });
    },
    [navigate, shouldSuppressToast, showNotice],
  );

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
    isNotificationRead,
    refetch,
    fetchNextPage,
    markAllAsRead,
  } = useNotifications({ open, onLiveNotification: handleLiveNotification });
  isNotificationReadRef.current = isNotificationRead;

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
      <SheetContent side="right" className="w-full sm:max-w-md p-0 sm:p-0 gap-0 overflow-hidden">
        <div className="min-h-20 px-4 sm:px-6 py-4 pr-16 border-b border-line flex items-center">
          <SheetTitle>Notifications</SheetTitle>
          <SheetDescription className="sr-only">Your recent notifications</SheetDescription>
        </div>
        <div className="px-4 sm:px-6 py-2 border-b border-line flex items-center justify-between gap-2">
          <Link
            to="/settings#notifications"
            onClick={() => setOpen(false)}
            className="-ml-2 inline-flex items-center min-h-11 px-2 rounded-xl text-sm font-bold text-primary hover:bg-surface-2 active:bg-surface-3"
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
