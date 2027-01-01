import React, { lazy, Suspense, useCallback, useEffect, useRef } from 'react';
import { LoaderCircle, Zap } from 'lucide-react';
import { Navigate, Outlet, Route, Routes, matchPath, useLocation, useNavigate, useNavigationType, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { useRoom } from '../features/room';
import { errorText } from '../lib/errors';
import type { HttpError } from '../lib/http';
import { clearPreferences, getPreference } from '../lib/preferences';
import { navDestinations } from '../components/layout/Sidebar';
import { deleteAccount } from '../services/accountService';
import Board from '../pages/Board';
import BoardQuestion from '../pages/BoardQuestion';
import Dashboard from '../pages/Dashboard';
import Explore from '../pages/Explore';
import Group from '../pages/Group';
import Groups from '../pages/Groups';
import Landing from '../pages/Landing';
import Login from '../pages/Login';
import MyQuestions from '../pages/MyQuestions';
import Notes from '../pages/Notes';
import Onboarding from '../pages/Onboarding';
import People from '../pages/People';
import Person from '../pages/Person';
import Post from '../pages/Post';
import PostEditor from '../pages/PostEditor';
import Posts from '../pages/Posts';
import Profile from '../pages/Profile';
import SessionSummary from '../pages/SessionSummary';
import Settings from '../pages/Settings';
import { AppShell, useAppShell } from './layout';
import { ADMIN_PATHS } from './adminPaths';
import { useSession } from './session';
import type { AuthMode, ScreenId } from '../types/ui';

function getSafeReturnTarget(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from;
  if (typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')) {
    return from;
  }
  return '/explore';
}

const LandingRoute: React.FC = () => {
  const { currentUser, setAuthError, handleLogout } = useSession();
  const navigate = useNavigate();

  return (
    <Landing
      currentUser={currentUser}
      onStart={() => navigate(currentUser ? '/explore' : '/login')}
      onOpenLogin={() => {
        setAuthError('');
        void navigate('/login');
      }}
      onLogout={handleLogout}
    />
  );
};

const AuthRouteLayout: React.FC = () => {
  const { currentUser, isSubmittingAuth, authError, setAuthError, handleAuthSubmit } =
    useSession();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    return () => {
      setAuthError('');
    };
  }, [setAuthError]);

  const returnTarget = getSafeReturnTarget(location.state);
  const rawSessionMessage = (location.state as { sessionMessage?: unknown } | null)?.sessionMessage;
  const sessionMessage = typeof rawSessionMessage === 'string' ? rawSessionMessage : '';

  if (currentUser) {
    return <Navigate to={returnTarget} replace />;
  }

  const mode: AuthMode = matchPath('/register', location.pathname) ? 'register' : 'login';

  return (
    <Login
      mode={mode}
      onModeChange={(nextMode) => {
        setAuthError('');
        void navigate(nextMode === 'register' ? '/register' : '/login', {
          replace: true,
          state: location.state,
        });
      }}
      onBack={() => navigate('/')}
      onSubmit={(form) => handleAuthSubmit(mode, form, returnTarget)}
      isSubmitting={isSubmittingAuth}
      errorMessage={authError || sessionMessage}
    />
  );
};

const RequireAuth: React.FC = () => {
  const { currentUser } = useSession();
  const location = useLocation();

  if (!currentUser) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }

  return <Outlet />;
};

const ExploreRoute: React.FC = () => {
  const { currentUser, handleLogout } = useSession();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const room = useRoom();
  const { setScreen } = useAppShell();
  const location = useLocation();
  const navigationType = useNavigationType();

  // The view is part of the address but not of the filters.
  const inHall = searchParams.get('view') === 'hall';
  const filterParams = new URLSearchParams(searchParams);
  filterParams.delete('view');
  const setView = (open: boolean, replace = false) => {
    const next = new URLSearchParams(searchParams);
    if (open) next.set('view', 'hall');
    else next.delete('view');
    setSearchParams(next, { replace });
  };

  // A remembered hall applies once, on a fresh visit of a bare /explore, never with reduced motion.
  const appliedRef = useRef(false);
  useEffect(() => {
    if (appliedRef.current) return;
    appliedRef.current = true;
    const fresh = navigationType !== 'POP' || location.key === 'default';
    if (!currentUser || !fresh || location.search) return;
    if (!getPreference(`hallView.${currentUser.id}`, false)) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    setView(true, true);
  }, []);

  const cancelPendingJoin = room.cancelPendingJoin;
  useEffect(() => cancelPendingJoin, [cancelPendingJoin]);

  return (
    <Explore
      currentUser={currentUser}
      search={filterParams.toString()}
      onSearchChange={(search, replace) => {
        const next = new URLSearchParams(search);
        if (inHall) next.set('view', 'hall');
        setSearchParams(next, { replace });
      }}
      hall={{
        open: inHall,
        onOpenChange: setView,
        nav: navDestinations(currentUser?.role === 'admin'),
        onNavigate: (destination) => {
          if (destination === 'logout') void handleLogout();
          else if (destination === 'rooms') void navigate('/rooms');
          else setScreen(destination as ScreenId);
        },
        onOpenProfile: (userId) => void navigate(`/people/${encodeURIComponent(userId)}`),
        enter: async (roomId, slug, watching, beforeShow) => {
          let seatId: string | undefined;
          let isStillSeated: (() => boolean) | undefined;
          const entered = await room.enterRoom(
            roomId, watching, { camera: false, microphone: false }, undefined, false,
            beforeShow && { onSeat: (id, checkStay) => {
              seatId = id;
              isStillSeated = checkStay;
            } },
          );
          if (entered) {
            await beforeShow?.(seatId);
            if (isStillSeated && !isStillSeated()) return false;
            void navigate(`/rooms/${encodeURIComponent(slug)}`, { state: { view: 'hall' } });
          }
          return entered;
        },
        errorMessage: room.errorMessage,
        entryErrorCode: room.entryErrorCode,
        currentSession: room.room ? {
          roomId: room.room.id,
          roomTitle: room.room.title,
          role: room.isLurking ? 'watching' : 'seated',
        } : null,
        onCancelEntry: cancelPendingJoin,
        onLeaveCurrentTable: () => room.leaveCurrentRoom({ stayOnPage: true }),
      }}
      onOpenRoom={(slug) => void navigate(`/rooms/${encodeURIComponent(slug)}`)}
      onCreateRoom={() => void navigate('/rooms')}
      onChooseTopics={() => void navigate('/onboarding', { state: { from: '/explore' } })}
      rejoin={{
        inRoom: Boolean(room.room),
        errorMessage: room.errorMessage,
        enter: async (target) => {
          const entered = await room.enterRoom(target.id, false, { camera: false, microphone: false });
          if (entered) void navigate(`/rooms/${encodeURIComponent(target.slug)}`);
          return entered;
        },
      }}
    />
  );
};

const GroupsRoute: React.FC = () => {
  const { currentUser } = useSession();
  const navigate = useNavigate();
  return (
    <Groups
      myUserId={currentUser?.id ?? ''}
      onOpenGroup={(groupId) => void navigate(`/groups/${encodeURIComponent(groupId)}`)}
    />
  );
};

const GroupRoute: React.FC = () => {
  const { groupId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const { currentUser } = useSession();
  const { room } = useRoom();
  const location = useLocation();
  const navigate = useNavigate();
  const onGone = useCallback(() => void navigate('/groups'), [navigate]);
  const onCodeUsed = useCallback(
    () => void navigate(location.pathname, { replace: true }),
    [location.pathname, navigate],
  );

  return (
    <Group
      key={groupId}
      groupId={groupId}
      inviteCode={searchParams.get('invite') ?? undefined}
      myUserId={currentUser?.id ?? ''}
      currentRoomId={room?.id}
      onOpenRoom={(slug) => void navigate(`/rooms/${encodeURIComponent(slug)}`)}
      onGone={onGone}
      onCodeUsed={onCodeUsed}
    />
  );
};

const DashboardRoute: React.FC = () => {
  const { currentUser } = useSession();
  const navigate = useNavigate();
  return <Dashboard currentUser={currentUser} onFindRoom={() => navigate('/explore')} />;
};

const ProfileRoute: React.FC = () => {
  const { currentUser } = useSession();
  const navigate = useNavigate();

  return (
    <Profile
      currentUser={currentUser}
      onOpenSummary={(sessionId) => navigate(`/sessions/${encodeURIComponent(sessionId)}/summary`)}
      onOpenSettings={() => navigate('/settings')}
      onOpenNotes={() => navigate('/notes')}
      onOpenAdmin={currentUser?.role === 'admin' ? () => void navigate('/admin') : undefined}
      onOpenPeople={() => navigate('/people')}
    />
  );
};

const NotesRoute: React.FC = () => {
  const { currentUser } = useSession();
  return (
    <Notes
      myUserId={currentUser?.id ?? ''}
      myDisplayName={currentUser?.displayName || currentUser?.username || 'Deleted user'}
    />
  );
};

const PostRoute: React.FC = () => {
  const { currentUser } = useSession();
  return <Post userId={currentUser?.id ?? ''} />;
};

const PostEditorRoute: React.FC = () => {
  const { currentUser } = useSession();
  return <PostEditor userId={currentUser?.id ?? ''} />;
};

const PeopleRoute: React.FC = () => {
  const { currentUser } = useSession();
  return <People myUserId={currentUser?.id ?? ''} />;
};

const PersonRoute: React.FC = () => {
  const { userId = '' } = useParams();
  return <Person userId={userId} />;
};

const MyQuestionsRoute: React.FC = () => {
  const { currentUser } = useSession();
  return (
    <MyQuestions
      myDisplayName={currentUser?.displayName || currentUser?.username || 'Deleted user'}
    />
  );
};

const SessionSummaryRoute: React.FC = () => {
  const { sessionId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const rawHostMessage = (location.state as { hostMessage?: unknown } | null)?.hostMessage;
  const hostMessage = typeof rawHostMessage === 'string' ? rawHostMessage : '';

  return (
    <SessionSummary
      sessionId={sessionId}
      hostMessage={hostMessage}
      onBackToRooms={() => navigate('/rooms')}
      onGoToProfile={() => navigate('/profile')}
    />
  );
};

const OnboardingRoute: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const rawTarget = getSafeReturnTarget(location.state);
  const returnTarget = rawTarget === '/onboarding' ? '/explore' : rawTarget;

  return <Onboarding onDone={() => void navigate(returnTarget, { replace: true })} />;
};

const DELETE_TIMEOUT_MS = 30_000;

const SettingsRoute: React.FC = () => {
  const { setAccountClosing } = useRoom();
  const { currentUser, handleAccountDeleted, handleSessionLost, isOtherUser } = useSession();
  const navigate = useNavigate();
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleDeleteAccount = async (password: string): Promise<void> => {
    if (!currentUser) return;
    const userId = currentUser.id;
    setAccountClosing(true);
    const controller = new AbortController();
    let timedOut = false;
    let timer: number | undefined;

    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
        reject(new Error('timeout'));
      }, DELETE_TIMEOUT_MS);
    });

    try {
      await Promise.race([deleteAccount(userId, password, controller.signal), timeoutPromise]);
      window.clearTimeout(timer);
      // A late answer must not touch whoever signed in meanwhile.
      if (isOtherUser(userId)) return;
      handleAccountDeleted();
    } catch (error) {
      window.clearTimeout(timer);
      // The suspended screen has taken over.
      if (isOtherUser(userId) || (error as HttpError).code === 'SUSPENDED') return;

      const err: HttpError = timedOut
        ? Object.assign(
            new Error(
              'We did not get an answer in time. It is unknown whether your account was deleted. You can try again.',
            ),
            { code: 'DELETE_TIMEOUT' },
          )
        : (error as HttpError);

      // A retry after a lost answer: the account may be gone, so keep quiet and leave nothing behind.
      if (err?.status === 401 || err?.code === 'UNAUTHENTICATED') {
        clearPreferences();
        const message = 'Your session has ended. Please log in again.';
        handleSessionLost(message);
        // In the state too: StrictMode's effect replay on the login page clears authError.
        void navigate('/login', { replace: true, state: { sessionMessage: message } });
        return;
      }
      setAccountClosing(false);

      if (!mountedRef.current) {
        toast.error(
          errorText(err, {
            RATE_LIMITED: 'Too many tries. Wait 15 minutes and try again.',
          }),
        );
        return;
      }

      throw err;
    }
  };

  return <Settings onDeleteAccount={handleDeleteAccount} />;
};

const NotFound: React.FC = () => {
  const navigate = useNavigate();

  return (
    <main className="bg-surface text-fg min-h-dvh flex items-center justify-center p-4 md:p-6">
      <Card className="max-w-md w-full text-center flex flex-col items-center gap-4">
        <div
          data-gradient="mark"
          className="size-11 rounded-xl bg-gradient-to-br from-primary to-accent text-primary-ink flex items-center justify-center shrink-0"
        >
          <Zap size={20} aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-display font-bold text-fg">Page not found</h1>
        <p className="text-sm text-fg-muted max-w-prose">
          The page you are looking for does not exist or has moved.
        </p>
        <Button type="button" variant="default" onClick={() => navigate('/')}>
          Back to home
        </Button>
      </Card>
    </main>
  );
};

const AdminLoadBroken: React.FC = () => (
  <div className="p-4 md:p-6">
    <Card className="space-y-4">
      <p role="alert" className="text-sm text-fg-muted">
        Could not load this. Try again.
      </p>
      {/* A failed lazy import is remembered, so only a reload tries again. */}
      <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
        Try again
      </Button>
    </Card>
  </div>
);

const AdminPages = lazy(() =>
  import('./AdminPages').catch(() => ({ default: AdminLoadBroken })),
);

const AdminGate: React.FC = () => {
  const { currentUser } = useSession();
  if (currentUser?.role !== 'admin') return <NotFound />;

  return (
    <Suspense
      fallback={
        <div className="min-h-32 flex items-center justify-center gap-2 p-4 text-sm text-fg-muted">
          <LoaderCircle size={20} className="animate-spin text-primary" aria-hidden="true" />
          Loading...
        </div>
      }
    >
      <AdminPages />
    </Suspense>
  );
};

export const AppRouter: React.FC = () => (
  <Routes>
    <Route element={<AppShell />}>
      <Route path="/" element={<LandingRoute />} />
      <Route element={<AuthRouteLayout />}>
        <Route path="/login" element={null} />
        <Route path="/register" element={null} />
      </Route>
      <Route element={<RequireAuth />}>
        <Route path="/explore" element={<ExploreRoute />} />
        <Route path="/dashboard" element={<DashboardRoute />} />
        <Route path="/profile" element={<ProfileRoute />} />
        <Route path="/onboarding" element={<OnboardingRoute />} />
        <Route path="/settings" element={<SettingsRoute />} />
        <Route path="/sessions/:sessionId/summary" element={<SessionSummaryRoute />} />
        <Route path="/groups" element={<GroupsRoute />} />
        <Route path="/groups/:groupId" element={<GroupRoute />} />
        <Route path="/notes" element={<NotesRoute />} />
        <Route path="/posts" element={<Posts />} />
        <Route path="/posts/new" element={<PostEditorRoute />} />
        <Route path="/posts/:id/edit" element={<PostEditorRoute />} />
        <Route path="/posts/:id" element={<PostRoute />} />
        <Route path="/people" element={<PeopleRoute />} />
        <Route path="/people/:userId" element={<PersonRoute />} />
        <Route path="/board" element={<Board />} />
        <Route path="/board/mine" element={<MyQuestionsRoute />} />
        <Route path="/board/:id" element={<BoardQuestion />} />
        <Route path="/rooms" element={null} />
        <Route path="/rooms/:roomId" element={null} />
      </Route>
      <Route element={<AdminGate />}>
        {ADMIN_PATHS.map((path) => (
          <Route key={path} path={path} element={null} />
        ))}
      </Route>
      <Route path="*" element={<NotFound />} />
    </Route>
  </Routes>
);
