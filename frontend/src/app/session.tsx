import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { clearPostDraft, clearPostDraftsAfterLogout } from '../features/posts';
import { afterRegister } from '../features/onboarding';
import { SuspendedScreen, type RetryResult } from '../features/suspension';
import { setAccessToken, setRefusalListener, type HttpError } from '../lib/http';
import { clearPreferences } from '../lib/preferences';
import { getMe, login, logout, register, restoreSession } from '../services/authService';
import type { RegisterPayload, SessionUser } from '@nexus/contracts';
import type { AuthMode } from '../types/ui';

interface SessionContextValue {
  currentUser: SessionUser | null;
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
  /** Reads my account again: an admin role may have been taken away. */
  reloadUser: () => Promise<void>;
  /** Immediately drops the local admin role and clears cached admin queries. */
  dropAdminRole: (userId: string) => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export const SessionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);
  const [authError, setAuthError] = useState('');

  const [suspension, setSuspension] = useState<{ until: string | null } | null>(null);

  const suspendedUserId = useRef<string | null>(null);
  const startedRef = useRef(false);
  const userIdRef = useRef<string | null>(null);
  userIdRef.current = currentUser?.id ?? null;
  const isOtherUser = useCallback(
    (userId: string) => userIdRef.current !== null && userIdRef.current !== userId,
    [],
  );

  const roleRef = useRef<SessionUser['role'] | null>(null);
  roleRef.current = currentUser?.role ?? null;
  const reloadRef = useRef<Promise<void> | null>(null);
  const reloadGenRef = useRef(0);

  const dropAdminRole = useCallback(
    (userId: string): void => {
      if (userIdRef.current !== userId) return;
      reloadGenRef.current += 1;
      reloadRef.current = null;
      setCurrentUser((prev) => (prev && prev.id === userId ? { ...prev, role: 'user' } : prev));
      void queryClient.cancelQueries({ queryKey: ['admin'] });
      queryClient.removeQueries({ queryKey: ['admin'] });
    },
    [queryClient],
  );

  const reloadUser = useCallback((): Promise<void> => {
    // One request, however many answers asked for it.
    if (reloadRef.current) return reloadRef.current;
    const gen = reloadGenRef.current;
    const pending = getMe()
      .then(({ user }) => {
        if (gen !== reloadGenRef.current || user.id !== userIdRef.current) return;
        const lostRole = roleRef.current === 'admin' && user.role !== 'admin';
        setCurrentUser(user);
        if (lostRole) {
          void queryClient.cancelQueries({ queryKey: ['admin'] });
          queryClient.removeQueries({ queryKey: ['admin'] });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (reloadRef.current === pending) {
          reloadRef.current = null;
        }
      });
    reloadRef.current = pending;
    return pending;
  }, [queryClient]);

  // Above the first refresh: that one can be refused too.
  useEffect(() => {
    setRefusalListener((refusal) => {
      if (refusal.code === 'NOT_ADMIN') {
        void reloadUser();
        return;
      }
      suspendedUserId.current ??= userIdRef.current;
      toast.dismiss();
      void queryClient.cancelQueries();
      queryClient.clear();
      setCurrentUser(null);
      setSuspension({ until: refusal.until });
    });
    return () => setRefusalListener(null);
  }, [queryClient, reloadUser]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    async function bootstrapAuth(): Promise<void> {
      try {
        const refreshed = await restoreSession();
        const me = await getMe();
        setCurrentUser(me.user || refreshed.user || null);
      } catch (error) {
        if ((error as HttpError).status === 401) setAccessToken(null);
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
        // The suspended screen says it.
        if ((error as HttpError).code === 'SUSPENDED') return;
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
    const userId = userIdRef.current;
    try {
      await logout();
    } finally {
      if (userId) clearPostDraft(userId);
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
    if (userIdRef.current) clearPostDraft(userIdRef.current);
    setAccessToken(null);
    void queryClient.cancelQueries();
    queryClient.clear();
    clearPreferences();
    void navigate('/', { replace: true });
    setCurrentUser(null);
    window.scrollTo(0, 0);
    toast('Your account was deleted.');
  }, [navigate, queryClient]);

  // One refresh: the answer says who is back, and the address has not changed.
  const retrySuspended = useCallback(async (): Promise<RetryResult> => {
    try {
      const { user } = await restoreSession();
      setCurrentUser(user);
      suspendedUserId.current = null;
      setSuspension(null);
      return 'in';
    } catch (error) {
      const { code, status } = error as HttpError;
      if (code === 'SUSPENDED') return 'still';
      if (status !== 401) return 'failed';
      const { pathname, search } = window.location;
      void navigate('/login', {
        replace: true,
        state: pathname === '/login' ? null : { from: `${pathname}${search}` },
      });
      suspendedUserId.current = null;
      setSuspension(null);
      return 'in';
    }
  }, [navigate]);

  const logoutSuspended = useCallback(async (): Promise<boolean> => {
    try {
      await logout();
    } catch {
      return false;
    }
    clearPostDraftsAfterLogout(suspendedUserId.current);
    suspendedUserId.current = null;
    void navigate('/login', { replace: true });
    setSuspension(null);
    return true;
  }, [navigate]);

  if (suspension) {
    return <SuspendedScreen until={suspension.until} onRetry={retrySuspended} onLogout={logoutSuspended} />;
  }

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
        reloadUser,
        dropAdminRole,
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
