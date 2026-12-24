import React from 'react';
import LandingNav from '../features/landing/LandingNav';
import LandingHero from '../features/landing/LandingHero';
import LandingFeatures from '../features/landing/LandingFeatures';
import LandingCta from '../features/landing/LandingCta';
import LandingFooter from '../features/landing/LandingFooter';
import type { AuthUser } from '@nexus/contracts';

interface LandingProps {
  onStart: () => void;
  onOpenLogin: () => void;
  onLogout: () => Promise<void> | void;
  currentUser: AuthUser | null;
}

const Landing: React.FC<LandingProps> = ({
  onStart,
  onOpenLogin,
  onLogout,
  currentUser,
}) => (
  <div className="bg-surface text-fg min-h-dvh overflow-x-hidden">
    <LandingNav
      currentUser={currentUser}
      onStart={onStart}
      onOpenLogin={onOpenLogin}
      onLogout={onLogout}
    />
    <div className="space-y-16 lg:space-y-24">
      <LandingHero
        currentUser={currentUser}
        onStart={onStart}
        onOpenLogin={onOpenLogin}
      />
      <LandingFeatures
        currentUser={currentUser}
        onStart={onStart}
        onOpenLogin={onOpenLogin}
      />
      <LandingCta
        currentUser={currentUser}
        onStart={onStart}
        onOpenLogin={onOpenLogin}
      />
      <LandingFooter />
    </div>
  </div>
);

export default Landing;
