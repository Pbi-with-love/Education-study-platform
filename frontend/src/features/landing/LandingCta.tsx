import React from 'react';
import type { AuthUser } from '@nexus/contracts';
import { Button } from '../../components/ui/button';

interface LandingCtaProps {
  currentUser: AuthUser | null;
  onStart: () => void;
  onOpenLogin: () => void;
}

const LandingCta: React.FC<LandingCtaProps> = ({
  currentUser,
  onStart,
  onOpenLogin,
}) => (
  <section className="py-20 px-6 md:px-12 max-w-4xl mx-auto text-center">
    <div className="glass rounded-[32px] p-10 md:p-16">
      <h2 className="text-3xl md:text-5xl font-display font-bold mb-4">
        Start a study session
      </h2>
      <p className="text-fg-muted max-w-xl mx-auto mb-8 leading-relaxed">
        {currentUser
          ? 'Join an open room or create one for your group.'
          : 'Sign in to join an open room or create one for your group.'}
      </p>
      <Button
        type="button"
        onClick={currentUser ? onStart : onOpenLogin}
        className="h-auto min-h-14 px-10 py-4 bg-[#B5B5FF] text-black rounded-full font-bold text-lg hover:bg-[#A5A5FF] cursor-pointer"
      >
        {currentUser ? 'Open Study Rooms' : 'Sign in to start'}
      </Button>
    </div>
  </section>
);

export default LandingCta;
