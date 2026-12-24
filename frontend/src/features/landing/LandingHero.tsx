import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, BrainCircuit, Globe } from 'lucide-react';
import type { AuthUser } from '@nexus/contracts';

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
    <main className="relative pt-32 pb-20 px-6 md:px-12 flex flex-col items-center justify-center text-center min-h-screen overflow-hidden">
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-blue-500/10 rounded-full blur-[120px] -z-10 animate-pulse"></div>

      <motion.div
        initial={prefersReduced ? false : { opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        transition={prefersReduced ? { duration: 0 } : { duration: 0.8 }}
        className="max-w-4xl"
      >
        <span className="px-4 py-1.5 rounded-full border border-white/10 bg-white/5 text-xs font-medium tracking-widest uppercase text-blue-400 mb-8 inline-block">
          The Future of Collaborative Learning
        </span>
        <h1 className="text-5xl sm:text-7xl md:text-9xl font-display font-bold tracking-tighter leading-[0.85] mb-12">
          THE NEXUS OF <br />
          <span className="text-gradient">SHARED MIND</span>
        </h1>
        <p className="text-xl text-fg-muted max-w-2xl mx-auto mb-12 leading-relaxed">
          Connect your cognitive potential to a global network of high-performance learners.
          Real-time collaboration, shared insights, and collective growth.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-6">
          <button type="button" onClick={currentUser ? onStart : onOpenLogin} className="group px-8 py-4 bg-white text-black rounded-full font-bold text-lg flex items-center gap-2 hover:scale-105 transition-all duration-300">
            {currentUser ? 'Enter the Nexus' : 'Login to Continue'} <ArrowRight className="group-hover:translate-x-1 transition-transform" />
          </button>
          <button type="button" onClick={onOpenLogin} className="px-8 py-4 glass rounded-full font-bold text-lg hover:bg-white/10 transition-all">
            Open Access Form
          </button>
        </div>
      </motion.div>

      {/* Floating Elements */}
      <div className="absolute top-1/4 left-10 animate-float opacity-20">
        <div className="w-32 h-32 glass rounded-3xl rotate-12 flex items-center justify-center">
          <BrainCircuit size={48} className="text-blue-400" />
        </div>
      </div>
      <div className="absolute bottom-1/4 right-10 animate-float opacity-20" style={{ animationDelay: '2s' }}>
        <div className="w-40 h-40 glass rounded-full -rotate-12 flex items-center justify-center">
          <Globe size={64} className="text-purple-400" />
        </div>
      </div>
    </main>
  );
};

export default LandingHero;
