import React from 'react';
import { Zap } from 'lucide-react';
import type { AuthUser } from '@nexus/contracts';
import { Button } from '../../components/ui/button';

interface LandingNavProps {
  currentUser: AuthUser | null;
  onStart: () => void;
  onOpenLogin: () => void;
  onLogout: () => Promise<void> | void;
}

const LandingNav: React.FC<LandingNavProps> = ({
  currentUser,
  onStart,
  onOpenLogin,
  onLogout,
}) => (
  <nav className="bg-surface border-b border-line sticky top-0 z-40">
    <div className="mx-auto max-w-7xl px-4 md:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
      <div className="flex items-center gap-2 sm:gap-3">
        <div
          data-gradient="mark"
          className="size-11 rounded-xl bg-gradient-to-br from-primary to-accent text-primary-ink flex items-center justify-center shrink-0"
        >
          <Zap size={20} aria-hidden="true" />
        </div>
        <span className="font-display font-bold text-xl text-fg">NEXUS</span>
      </div>

      <div className="flex items-center gap-2 sm:gap-4">
        {currentUser ? (
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={onLogout}
            >
              Logout
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={onStart}
            >
              Enter App
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={onOpenLogin}
            >
              Login
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={onOpenLogin}
            >
              Join Now
            </Button>
          </>
        )}
      </div>
    </div>
  </nav>
);

export default LandingNav;
