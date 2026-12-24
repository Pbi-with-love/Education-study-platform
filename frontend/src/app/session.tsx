import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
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
        navigate(returnTarget, { replace: true });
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
      navigate('/');
      setCurrentUser(null);
    }
  }, [navigate, queryClient]);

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
