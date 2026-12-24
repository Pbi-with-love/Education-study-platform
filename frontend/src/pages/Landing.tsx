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
  <div className="min-h-screen bg-[#050505] text-white selection:bg-blue-500/30 overflow-x-hidden">
    <LandingNav
      currentUser={currentUser}
      onStart={onStart}
      onOpenLogin={onOpenLogin}
      onLogout={onLogout}
    />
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
);

export default Landing;
