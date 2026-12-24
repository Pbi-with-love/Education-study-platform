import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import type { AuthUser } from '@nexus/contracts';
import { Button } from '../../components/ui/button';

interface LandingHeroProps {
  currentUser: AuthUser | null;
  onStart: () => void;
  onOpenLogin: () => void;
}

const LandingHero: React.FC<LandingHeroProps> = ({
  currentUser,
  onStart,
  onOpenLogin,
}) => {
  const prefersReduced = useReducedMotion();

  return (
    <main
      data-gradient="field"
      className="relative py-12 lg:py-16 px-4 md:px-6 lg:px-8 flex flex-col items-center justify-center text-center bg-gradient-to-b from-primary/15 to-transparent"
    >
      <motion.div
        initial={prefersReduced ? false : { opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={prefersReduced ? { duration: 0 } : { duration: 0.45 }}
        className="max-w-4xl mx-auto flex flex-col items-center"
      >
        <p className="text-sm text-fg-muted mb-6">
          Small-group study rooms
        </p>
        <h1 className="text-5xl sm:text-7xl lg:text-8xl font-display font-bold leading-none text-fg mb-8">
          THE NEXUS OF
          <br />
          SHARED MIND
        </h1>
        <p className="text-sm md:text-base text-fg-muted max-w-prose mx-auto mb-8 leading-relaxed">
          Nexus is a place to study in small groups in live rooms, with a shared timer.
        </p>
        <div className="flex items-center justify-center">
          <Button
            type="button"
            variant="default"
            size="lg"
            onClick={currentUser ? onStart : onOpenLogin}
          >
            {currentUser ? 'Enter the Nexus' : 'Login to Continue'}
            <ArrowRight size={20} aria-hidden="true" />
          </Button>
        </div>
      </motion.div>
    </main>
  );
};

export default LandingHero;
