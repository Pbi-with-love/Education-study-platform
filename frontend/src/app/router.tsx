import React, { useEffect } from 'react';
import { Navigate, Outlet, Route, Routes, matchPath, useLocation, useNavigate } from 'react-router';
import Dashboard from '../pages/Dashboard';
import Explore from '../pages/Explore';
import Landing from '../pages/Landing';
import Login from '../pages/Login';
import Profile from '../pages/Profile';
import { AppShell, useAppShell } from './layout';
import { useSession } from './session';
import type { AuthMode } from '../types/ui';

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
        navigate('/login');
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

  if (currentUser) {
    return <Navigate to={returnTarget} replace />;
  }

  const mode: AuthMode = matchPath('/register', location.pathname) ? 'register' : 'login';

  return (
    <Login
      mode={mode}
      onModeChange={(nextMode) => {
        setAuthError('');
        navigate(nextMode === 'register' ? '/register' : '/login', {
          replace: true,
          state: location.state,
        });
      }}
      onBack={() => navigate('/')}
      onSubmit={(form) => handleAuthSubmit(mode, form, returnTarget)}
      isSubmitting={isSubmittingAuth}
      errorMessage={authError}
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
  const { currentUser } = useSession();
  const { setScreen, searchQuery, onSearch } = useAppShell();

  return (
    <Explore
      setScreen={setScreen}
      currentUser={currentUser}
      searchQuery={searchQuery}
      setSearchQuery={onSearch}
    />
  );
};

const DashboardRoute: React.FC = () => {
  const { currentUser } = useSession();
  return <Dashboard currentUser={currentUser} />;
};

const ProfileRoute: React.FC = () => {
  const { currentUser } = useSession();
  return <Profile currentUser={currentUser} />;
};

const NotFound: React.FC = () => {
  const navigate = useNavigate();

  return (
    <main className="min-h-screen bg-[#050505] text-white flex items-center justify-center p-4 md:p-8">
      <div className="glass rounded-[32px] p-8 md:p-12 max-w-xl w-full text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-blue-400 mb-4">404</p>
        <h1 className="text-3xl sm:text-4xl font-display font-bold mb-4">Page not found</h1>
        <p className="text-fg-muted mb-8">
          The page you are looking for does not exist or has moved.
        </p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="px-8 py-3.5 rounded-full bg-[#B5B5FF] text-black font-semibold hover:bg-[#A5A5FF] transition-colors"
        >
          Back to home
        </button>
      </div>
    </main>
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
        <Route path="/rooms" element={null} />
        <Route path="/rooms/:roomId" element={null} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Route>
  </Routes>
);
