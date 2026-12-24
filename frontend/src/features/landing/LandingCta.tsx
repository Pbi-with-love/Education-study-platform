import React from 'react';
import type { AuthUser } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';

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
  <section className="mx-auto max-w-7xl px-4 md:px-6 lg:px-8">
    <Card className="p-8 md:p-12 text-center flex flex-col items-center">
      <h2 className="text-2xl md:text-3xl font-display font-bold text-fg mb-4">
        Start a study session
      </h2>
      <p className="text-sm md:text-base text-fg-muted max-w-prose mx-auto mb-6 leading-relaxed">
        {currentUser
          ? 'Join an open room or create one for your group.'
          : 'Sign in to join an open room or create one for your group.'}
      </p>
      <Button
        type="button"
        variant="secondary"
        size="lg"
        onClick={currentUser ? onStart : onOpenLogin}
      >
        {currentUser ? 'Open Study Rooms' : 'Sign in to start'}
      </Button>
    </Card>
  </section>
);

export default LandingCta;
