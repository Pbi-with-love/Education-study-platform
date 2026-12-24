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
    <main className="relative pt-32 pb-20 px-6 md:px-12 flex flex-col items-center justify-center text-center min-h-[85vh] overflow-hidden">
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-blue-500/10 rounded-full blur-[120px] -z-10"
        aria-hidden="true"
      />

      <motion.div
        initial={prefersReduced ? false : { opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={prefersReduced ? { duration: 0 } : { duration: 0.45 }}
        className="max-w-4xl"
      >
        <span className="px-4 py-1.5 rounded-full border border-white/10 bg-white/5 text-xs font-medium tracking-widest uppercase text-blue-400 mb-8 inline-block">
          Small-group study rooms
        </span>
        <h1 className="text-5xl sm:text-7xl md:text-9xl font-display font-bold tracking-tighter leading-[0.85] mb-10">
          THE NEXUS OF
          <br />
          <span className="text-gradient">SHARED MIND</span>
        </h1>
        <p className="text-xl text-fg-muted max-w-2xl mx-auto mb-12 leading-relaxed">
          Nexus is a place to study in small groups in live rooms, with a shared timer.
        </p>
        <div className="flex items-center justify-center">
          <Button
            type="button"
            variant="light"
            onClick={currentUser ? onStart : onOpenLogin}
            className="h-auto min-h-14 px-8 py-4 rounded-full font-bold text-lg flex items-center gap-2 cursor-pointer"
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
