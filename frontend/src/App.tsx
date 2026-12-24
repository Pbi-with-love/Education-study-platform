import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';

// Layout Components
import Sidebar from './components/layout/Sidebar';
import Topbar from './components/layout/Topbar';

// Page Components
import Landing from './pages/Landing';
import Explore from './pages/Explore';
import Dashboard from './pages/Dashboard';
import Profile from './pages/Profile';
import StudyRoom from './pages/StudyRoom';
import Login from './pages/Login';
import { getMe, login, logout, register, restoreSession } from './services/authService';
import type { AuthUser, RegisterPayload } from '@nexus/contracts';
import type { AuthMode, ScreenId } from './types/ui';

const App: React.FC = () => {
  const [screen, setScreen] = useState<ScreenId>('landing');
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);
  const [authError, setAuthError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    let isMounted = true;

    async function bootstrapAuth() {
      try {
        const refreshed = await restoreSession();
        const me = await getMe();

        if (isMounted) {
          setCurrentUser(me.user || refreshed.user || null);
        }
      } catch {
        if (isMounted) {
          setCurrentUser(null);
        }
      } finally {
        if (isMounted) {
          setIsBootstrapping(false);
        }
      }
    }

    bootstrapAuth();

    return () => {
      isMounted = false;
    };
  }, []);

  const getTitle = (): string => {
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
      default:
        return '';
    }
  };

  async function handleAuthSubmit(form: RegisterPayload): Promise<void> {
    setIsSubmittingAuth(true);
    setAuthError('');

    try {
      const response =
        authMode === 'register' ? await register(form) : await login(form);
      setCurrentUser(response.user);
      setScreen('explore');
    } catch (error) {
      setAuthError(
        error instanceof Error && error.message
          ? error.message
          : 'Authentication failed.',
      );
    } finally {
      setIsSubmittingAuth(false);
    }
  }

  async function handleLogout(): Promise<void> {
    try {
      await logout();
    } finally {
      setCurrentUser(null);
      setScreen('landing');
    }
  }

  function handleEnterApp(): void {
    if (!currentUser) {
      setAuthMode('login');
      setScreen('login');
      return;
    }

    setScreen('explore');
  }

  function handleOpenLogin(mode: AuthMode = 'login'): void {
    setAuthMode(mode);
    setAuthError('');
    setScreen('login');
  }

  const renderContent = () => {
    if (isBootstrapping) {
      return (
        <div className="min-h-screen bg-[#050505] text-white flex items-center justify-center">
          <div className="glass rounded-[28px] px-8 py-6 text-center">
            <p className="text-sm uppercase tracking-[0.28em] text-blue-400 mb-3">Nexus</p>
            <p className="text-fg-muted">Restoring your session...</p>
          </div>
        </div>
      );
    }

    if (screen === 'landing') {
      return (
        <Landing
          currentUser={currentUser}
          onStart={handleEnterApp}
          onOpenLogin={() => handleOpenLogin('login')}
          onLogout={handleLogout}
        />
      );
    }

    if (screen === 'login') {
      return (
        <Login
          mode={authMode}
          onModeChange={setAuthMode}
          onBack={() => setScreen('landing')}
          onSubmit={handleAuthSubmit}
          isSubmitting={isSubmittingAuth}
          errorMessage={authError}
        />
      );
    }

    return (
      <div className="min-h-screen flex">
        <Sidebar currentScreen={screen} setScreen={setScreen} onLogout={handleLogout} />

        <div className="flex-1 md:ml-20 min-w-0">
          <Topbar
            title={getTitle()}
            currentScreen={screen}
            setScreen={setScreen}
            currentUser={currentUser}
            onLogout={handleLogout}
            searchQuery={searchQuery}
            onSearch={(q) => {
              setSearchQuery(q);
              if (screen !== 'explore') setScreen('explore');
            }}
          />

          <main className="min-h-[calc(100vh-80px)]">
            <AnimatePresence mode="wait">
              {screen !== 'study' && (
                <motion.div
                  key={screen}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  transition={{ duration: 0.3 }}
                >
                  {screen === 'explore' && (
                    <Explore
                      setScreen={setScreen}
                      currentUser={currentUser}
                      searchQuery={searchQuery}
                      setSearchQuery={setSearchQuery}
                    />
                  )}
                  {screen === 'dashboard' && <Dashboard currentUser={currentUser} />}
                  {screen === 'profile' && <Profile currentUser={currentUser} />}
                </motion.div>
              )}
            </AnimatePresence>
            {/* StudyRoom stays mounted to preserve room connection when navigating away */}
            <div className={screen === 'study' ? '' : 'hidden'}>
              <StudyRoom
                currentUser={currentUser}
                onRequireLogin={() => handleOpenLogin('login')}
                isActive={screen === 'study'}
              />
            </div>
          </main>
        </div>
      </div>
    );
  };

  return <MotionConfig reducedMotion="user">{renderContent()}</MotionConfig>;
};

export default App;
