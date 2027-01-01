import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { matchPath, useLocation, useNavigate, useOutlet, useSearchParams } from 'react-router';
import Sidebar from '../components/layout/Sidebar';
import Topbar from '../components/layout/Topbar';
import { Button } from '../components/ui/button';
import { cn } from '../lib/utils';
import { GroupChatProvider } from '../features/groups';
import { LiveProvider } from '../features/live';
import { NotificationBell } from '../features/notifications';
import { afterStay, RoomProvider, useFocusHolding, useRoom, type StayEndCause } from '../features/room';
import StudyRoom from '../pages/StudyRoom';
import { useSession } from './session';
import { isAdminPath } from './adminPaths';
import type { ScreenId } from '../types/ui';

interface AppShellContextValue {
  setScreen: (screen: ScreenId) => void;
  searchQuery: string;
  onSearch: (query: string) => void;
}

const AppShellContext = createContext<AppShellContextValue | null>(null);

export function useAppShell(): AppShellContextValue {
  const ctx = useContext(AppShellContext);
  if (!ctx) {
    throw new Error('useAppShell must be used within AppShell');
  }
  return ctx;
}

function isRoomsPath(pathname: string): boolean {
  return Boolean(matchPath('/rooms', pathname) || matchPath('/rooms/:roomId', pathname));
}

function getScreenFromPath(pathname: string, isAdmin: boolean): ScreenId {
  if (matchPath('/explore', pathname)) return 'explore';
  if (matchPath('/dashboard', pathname)) return 'dashboard';
  if (matchPath('/profile', pathname)) return 'profile';
  if (matchPath('/onboarding', pathname)) return 'onboarding';
  if (matchPath('/settings', pathname)) return 'settings';
  // For everybody else these addresses are unknown ones, frame and all.
  if (isAdmin && isAdminPath(pathname)) return 'admin';
  if (matchPath('/sessions/:sessionId/summary', pathname)) return 'summary';
  if (isRoomsPath(pathname)) return 'study';
  if (matchPath('/groups', pathname) || matchPath('/groups/:groupId', pathname)) return 'groups';
  if (matchPath('/notes', pathname)) return 'notes';
  if (
    matchPath('/people', pathname) ||
    matchPath('/people/:userId', pathname) ||
    matchPath('/board', pathname) ||
    matchPath('/board/mine', pathname) ||
    matchPath('/board/:id', pathname) ||
    matchPath('/posts/*', pathname)
  ) {
    return 'people';
  }
  if (matchPath('/login', pathname) || matchPath('/register', pathname)) return 'login';
  return 'landing';
}

function getPageTitle(screen: ScreenId): string {
  switch (screen) {
    case 'login':
      return 'Secure Access';
    case 'explore':
      return 'Network Explorer';
    case 'dashboard':
      return 'Performance Dashboard';
    case 'profile':
      return 'Neural Profile';
    case 'study':
      return 'Active Study Room';
    case 'groups':
      return 'Groups';
    case 'notes':
      return 'Notes';
    case 'people':
      return 'Community';
    case 'summary':
      return 'Session Summary';
    case 'onboarding':
      return 'Study preferences';
    case 'settings':
      return 'Settings';
    case 'admin':
      return 'Admin';
    default:
      return '';
  }
}

const AppShellContent: React.FC<{ skipLobbyRedirectRef: React.MutableRefObject<boolean> }> = ({
  skipLobbyRedirectRef,
}) => {
  const { currentUser, handleLogout } = useSession();
  const { room, callState, leaveCall, stopScreenShare, isLurking } = useRoom();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const outlet = useOutlet();
  const prefersReducedMotion = useReducedMotion();

  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;
  // Tidying a room's address keeps what the navigation carried (the view it came from).
  const stateRef = useRef(location.state);
  stateRef.current = location.state;

  const prevPathnameRef = useRef(location.pathname);
  const pageVisitRef = useRef(0);
  if (prevPathnameRef.current !== location.pathname) {
    prevPathnameRef.current = location.pathname;
    pageVisitRef.current += 1;
  }
  const effectiveActiveRoomId = currentUser ? (room?.id ?? null) : null;
  const effectiveActiveRoomSlug = currentUser ? (room?.slug ?? room?.id ?? null) : null;
  const prevActiveRoomIdRef = useRef<string | null>(effectiveActiveRoomId);

  const roomMatch = matchPath('/rooms/:roomId', location.pathname);
  const urlRoomId = roomMatch?.params.roomId ?? null;
  const isAdmin = currentUser?.role === 'admin';
  const currentScreen = getScreenFromPath(location.pathname, isAdmin);
  // One key for all admin pages: their row of links keeps the focus and does not fade.
  const pageKey =
    currentScreen === 'admin' ? 'admin' : `${location.pathname}:${pageVisitRef.current}`;
  const isRoomsRoute = currentScreen === 'study';
  const isExploreRoute = currentScreen === 'explore';
  const showChrome =
    Boolean(currentUser) &&
    (currentScreen === 'explore' ||
      currentScreen === 'dashboard' ||
      currentScreen === 'profile' ||
      currentScreen === 'study' ||
      currentScreen === 'groups' ||
      currentScreen === 'notes' ||
      currentScreen === 'people' ||
      currentScreen === 'summary' ||
      currentScreen === 'onboarding' ||
      currentScreen === 'settings' ||
      currentScreen === 'admin');

  // The 3D hall is full screen. Not showChrome: that would remount Explore.
  const isHall = isExploreRoute && searchParams.get('view') === 'hall';

  const searchQuery = isExploreRoute ? (searchParams.get('q') ?? '') : '';

  const setScreen = useCallback(
    (screen: ScreenId) => {
      switch (screen) {
        case 'landing':
          void navigate('/');
          break;
        case 'login':
          void navigate('/login');
          break;
        case 'explore':
          void navigate('/explore');
          break;
        case 'groups':
          void navigate('/groups');
          break;
        case 'notes':
          void navigate('/notes');
          break;
        case 'people':
          void navigate('/people');
          break;
        case 'dashboard':
          void navigate('/dashboard');
          break;
        case 'profile':
          void navigate('/profile');
          break;
        case 'study':
          void navigate(
            effectiveActiveRoomSlug ? `/rooms/${encodeURIComponent(effectiveActiveRoomSlug)}` : '/rooms',
          );
          break;
        case 'onboarding':
          void navigate('/onboarding');
          break;
        case 'settings':
          void navigate('/settings');
          break;
        case 'admin':
          void navigate('/admin');
          break;
      }
    },
    [effectiveActiveRoomSlug, navigate],
  );

  const handleSearch = useCallback(
    (query: string) => {
      if (isExploreRoute) {
        const next = new URLSearchParams(searchParams);
        if (query) {
          next.set('q', query);
        } else {
          next.delete('q');
        }
        next.delete('page');
        setSearchParams(next, { replace: true });
      } else {
        void navigate(query ? `/explore?q=${encodeURIComponent(query)}` : '/explore');
      }
    },
    [isExploreRoute, navigate, searchParams, setSearchParams],
  );

  // Sync URL when active room starts or ends while on a /rooms path
  useEffect(() => {
    const prev = prevActiveRoomIdRef.current;
    prevActiveRoomIdRef.current = effectiveActiveRoomId;

    if (prev === effectiveActiveRoomId) return;

    if (effectiveActiveRoomId) {
      skipLobbyRedirectRef.current = false;
      if (!isRoomsPath(pathnameRef.current)) return;
      void navigate(`/rooms/${encodeURIComponent(effectiveActiveRoomSlug ?? effectiveActiveRoomId)}`, { replace: true, state: stateRef.current });
      return;
    }

    if (skipLobbyRedirectRef.current) {
      skipLobbyRedirectRef.current = false;
      return;
    }

    if (!isRoomsPath(pathnameRef.current)) return;
    void navigate('/rooms', { replace: true });
  }, [effectiveActiveRoomId, navigate, skipLobbyRedirectRef]);

  // Enforce single room: navigating to /rooms/other while in a room replaces back to active room
  const hasInviteQuery = new URLSearchParams(location.search).has('invite');
  useEffect(() => {
    if (
      currentUser &&
      effectiveActiveRoomId &&
      isRoomsRoute &&
      (urlRoomId !== effectiveActiveRoomSlug || hasInviteQuery)
    ) {
      void navigate(`/rooms/${encodeURIComponent(effectiveActiveRoomSlug ?? effectiveActiveRoomId)}`, { replace: true, state: stateRef.current });
    }
  }, [currentUser, effectiveActiveRoomId, effectiveActiveRoomSlug, hasInviteQuery, isRoomsRoute, navigate, urlRoomId]);

  const contextValue: AppShellContextValue = {
    setScreen,
    searchQuery,
    onSearch: handleSearch,
  };

  if (!currentUser) {
    return <AppShellContext.Provider value={contextValue}>{outlet}</AppShellContext.Provider>;
  }

  return (
    <AppShellContext.Provider value={contextValue}>
      <div className={showChrome ? cn('flex bg-surface', isHall ? 'h-dvh' : 'min-h-dvh') : undefined}>
        {showChrome && !isHall && (
          <Sidebar
            currentScreen={currentScreen}
            setScreen={setScreen}
            onLogout={handleLogout}
            isAdmin={isAdmin}
          />
        )}

        <div className={showChrome ? 'flex-1 min-w-0 flex flex-col' : undefined}>
          {showChrome && !isHall && (
            <Topbar
              title={getPageTitle(currentScreen)}
              currentScreen={currentScreen}
              setScreen={setScreen}
              currentUser={currentUser}
              onLogout={handleLogout}
              searchQuery={searchQuery}
              onSearch={handleSearch}
              notificationsSlot={<NotificationBell />}
            />
          )}

          <div
            role={showChrome ? 'main' : undefined}
            className={
              showChrome
                ? isHall
                  ? 'flex-1 min-h-0'
                  : 'min-h-[calc(100dvh-var(--topbar-h))]'
                : undefined
            }
          >
            {!showChrome ? (
              outlet
            ) : (
              <AnimatePresence mode="popLayout">
                {!isRoomsRoute && outlet && (
                  <motion.div
                    key={pageKey}
                    className={isHall ? 'h-full' : undefined}
                    initial={
                      prefersReducedMotion || currentScreen === 'summary'
                        ? false
                        : { opacity: 0 }
                    }
                    animate={{ opacity: 1 }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
                  >
                    {outlet}
                  </motion.div>
                )}
              </AnimatePresence>
            )}

            {/* StudyRoom stays mounted while on /rooms or while in an active room */}
            {(isRoomsRoute || Boolean(effectiveActiveRoomId)) && (
              <div className={isRoomsRoute ? '' : 'hidden'} hidden={!isRoomsRoute}>
                <StudyRoom
                  currentUser={currentUser}
                  onRequireLogin={() => navigate('/login')}
                  isActive={isRoomsRoute}
                  urlRoomId={urlRoomId}
                  onBackToRooms={() => navigate('/rooms')}
                />
              </div>
            )}
          </div>

          {showChrome && !isRoomsRoute && Boolean(effectiveActiveRoomId) && room && (
            <div
              role="region"
              aria-label="Active study room bar"
              className={cn(
                'sticky md:bottom-0 z-40 bg-surface-1 border-t border-line px-4 py-2 flex flex-wrap items-center justify-between gap-2',
                isHall ? 'bottom-0' : 'bottom-16',
              )}
            >
              <div className="min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-sm font-bold text-fg truncate" title={room.title}>
                  {room.title}
                </span>
                <span className="text-xs text-fg-muted">
                  {(() => {
                    if (callState?.status === 'connected') {
                      const parts = ['In call'];
                      if (callState.sources.microphone.status === 'active') parts.push('Mic on');
                      if (callState.sources.camera.status === 'active') parts.push('Cam on');
                      if (callState.sources.screen_share.status === 'active') {
                        parts.push('Sharing screen');
                      } else if (callState.sources.screen_share.status === 'pending') {
                        parts.push('Starting screen share');
                      }
                      return parts.join(' · ');
                    }
                    if (callState?.status === 'joining' || callState?.status === 'reconnecting') {
                      return 'Connecting to call';
                    }
                    return isLurking ? 'Watching' : 'Seated';
                  })()}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(callState?.sources.screen_share.status === 'pending' ||
                  callState?.sources.screen_share.status === 'active') && (
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => void stopScreenShare()}
                  >
                    Stop sharing
                  </Button>
                )}
                {callState?.status === 'connected' && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void leaveCall()}
                  >
                    Leave call
                  </Button>
                )}
                <Button
                  type="button"
                  variant="default"
                  onClick={() =>
                    void navigate(
                      `/rooms/${encodeURIComponent(effectiveActiveRoomSlug ?? effectiveActiveRoomId!)}`,
                    )
                  }
                >
                  Return
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShellContext.Provider>
  );
};

const LiveBridge: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useSession();
  const held = useFocusHolding();

  return (
    <LiveProvider currentUser={currentUser} held={held}>
      <GroupChatProvider userId={currentUser?.id ?? null}>{children}</GroupChatProvider>
    </LiveProvider>
  );
};

export const AppShell: React.FC = () => {
  const { currentUser, handleSessionLost } = useSession();
  const navigate = useNavigate();
  const skipLobbyRedirectRef = useRef(false);

  const onSessionLost = useCallback(
    (roomId: string, message: string, inviteCode?: string) => {
      handleSessionLost(message);
      const from = inviteCode
        ? `/rooms/${encodeURIComponent(roomId)}?invite=${encodeURIComponent(inviteCode)}`
        : `/rooms/${encodeURIComponent(roomId)}`;
      void navigate('/login', {
        replace: true,
        state: { from, sessionMessage: message },
      });
    },
    [handleSessionLost, navigate],
  );

  const onStayEnded = useCallback(
    (info: {
      sessionId: string | null;
      cause: StayEndCause;
      isLurking: boolean;
      message?: string;
      beforeEntry?: boolean;
    }) => {
      if (info.beforeEntry) {
        skipLobbyRedirectRef.current = true;
      }
      if (afterStay(info.cause, info.isLurking) === 'summary' && info.sessionId) {
        skipLobbyRedirectRef.current = true;
        void navigate(`/sessions/${encodeURIComponent(info.sessionId)}/summary`, {
          replace: true,
          state: info.message ? { hostMessage: info.message } : undefined,
        });
      }
    },
    [navigate],
  );

  return (
    <RoomProvider
      currentUser={currentUser}
      onSessionLost={onSessionLost}
      onStayEnded={onStayEnded}
    >
      <LiveBridge>
        <AppShellContent skipLobbyRedirectRef={skipLobbyRedirectRef} />
      </LiveBridge>
    </RoomProvider>
  );
};
