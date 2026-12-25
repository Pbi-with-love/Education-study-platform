import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { afterRegister } from '../features/onboarding';
import { setAccessToken } from '../lib/http';
import { clearPreferences } from '../lib/preferences';
import { getMe, login, logout, register, restoreSession } from '../services/authService';
import type { AuthUser, RegisterPayload } from '@nexus/contracts';
import type { AuthMode } from '../types/ui';

interface SessionContextValue {
  currentUser: AuthUser | null;
  isBootstrapping: boolean;
  isSubmittingAuth: boolean;
  authError: string;
  setAuthError: React.Dispatch<React.SetStateAction<string>>;
  handleAuthSubmit: (mode: AuthMode, form: RegisterPayload, returnTarget?: string) => Promise<void>;
  handleLogout: () => Promise<void>;
  handleSessionLost: (message: string) => void;
  handleAccountDeleted: () => void;
  /** True when somebody else than `userId` is signed in by now. */
  isOtherUser: (userId: string) => boolean;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export const SessionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);
  const [authError, setAuthError] = useState('');

  const startedRef = useRef(false);
  const userIdRef = useRef<string | null>(null);
  userIdRef.current = currentUser?.id ?? null;
  const isOtherUser = useCallback(
    (userId: string) => userIdRef.current !== null && userIdRef.current !== userId,
    [],
  );

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    async function bootstrapAuth(): Promise<void> {
      try {
        const refreshed = await restoreSession();
        const me = await getMe();
        setCurrentUser(me.user || refreshed.user || null);
      } catch {
        setCurrentUser(null);
      } finally {
        setIsBootstrapping(false);
      }
    }

    void bootstrapAuth();
  }, []);

  const handleAuthSubmit = useCallback(
    async (mode: AuthMode, form: RegisterPayload, returnTarget = '/explore'): Promise<void> => {
      setIsSubmittingAuth(true);
      setAuthError('');

      try {
        const response = mode === 'register' ? await register(form) : await login(form);
        if (mode === 'register') {
          const dest = afterRegister(returnTarget);
          void navigate(dest.to, { replace: true, state: dest.state });
        } else {
          void navigate(returnTarget, { replace: true });
        }
        setCurrentUser(response.user);
      } catch (error) {
        setAuthError(
          error instanceof Error && error.message ? error.message : 'Authentication failed.',
        );
      } finally {
        setIsSubmittingAuth(false);
      }
    },
    [navigate],
  );

  const handleLogout = useCallback(async (): Promise<void> => {
    try {
      await logout();
    } finally {
      queryClient.clear();
      void navigate('/');
      setCurrentUser(null);
    }
  }, [navigate, queryClient]);

  const handleSessionLost = useCallback(
    (message: string): void => {
      setAccessToken(null);
      queryClient.clear();
      setAuthError(message);
      setCurrentUser(null);
    },
    [queryClient],
  );

  const handleAccountDeleted = useCallback((): void => {
    setAccessToken(null);
    void queryClient.cancelQueries();
    queryClient.clear();
    clearPreferences();
    void navigate('/', { replace: true });
    setCurrentUser(null);
    window.scrollTo(0, 0);
    toast('Your account was deleted.');
  }, [navigate, queryClient]);

  if (isBootstrapping) {
    return (
      <div className="min-h-screen bg-surface text-fg flex items-center justify-center p-4">
        <div className="glass rounded-2xl px-8 py-6 text-center space-y-2">
          <p className="text-sm font-bold text-primary">Nexus</p>
          <p className="text-sm text-fg-muted">Restoring your session...</p>
        </div>
      </div>
    );
  }

  return (
    <SessionContext.Provider
      value={{
        currentUser,
        isBootstrapping,
        isSubmittingAuth,
        authError,
        setAuthError,
        handleAuthSubmit,
        handleLogout,
        handleSessionLost,
        handleAccountDeleted,
        isOtherUser,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
};

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession must be used within a SessionProvider');
  }
  return ctx;
}
