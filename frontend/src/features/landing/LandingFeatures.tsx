import React from 'react';
import type { AuthUser } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card, CardTitle } from '../../components/ui/card';

interface LandingFeaturesProps {
  currentUser: AuthUser | null;
  onStart: () => void;
  onOpenLogin: () => void;
}

const LandingFeatures: React.FC<LandingFeaturesProps> = ({
  currentUser,
  onStart,
  onOpenLogin,
}) => (
  <section id="features" className="mx-auto max-w-7xl px-4 md:px-6 lg:px-8">
    <div className="mb-8 md:mb-12 text-center">
      <h2 className="text-2xl md:text-3xl font-display font-bold text-fg mb-4">
        What is inside a study room
      </h2>
      <p className="text-sm text-fg-muted max-w-prose mx-auto">
        Tools for studying together in a small group.
      </p>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 md:gap-6 items-stretch">
      <Card className="lg:col-span-7 flex flex-col justify-between h-full">
        <div>
          <CardTitle className="mb-2">Live study rooms</CardTitle>
          <p className="text-sm text-fg-muted max-w-prose leading-relaxed">
            Join a room with live chat and emoji reactions so everyone can share notes and react as you work through material together.
          </p>
        </div>
        <p className="mt-4 text-xs text-fg-subtle">
          {['Live chat', 'Emoji reactions'].join(' · ')}
        </p>
      </Card>

      <Card className="lg:col-span-5 flex flex-col justify-between h-full">
        <div>
          <CardTitle className="mb-2">Shared Pomodoro timer</CardTitle>
          <p className="text-sm text-fg-muted max-w-prose leading-relaxed">
            The host runs one Pomodoro timer that the whole room sees.
          </p>
        </div>
      </Card>

      <Card className="lg:col-span-4 flex flex-col justify-between h-full">
        <div>
          <CardTitle className="mb-2">Camera and microphone</CardTitle>
          <p className="text-sm text-fg-muted max-w-prose leading-relaxed">
            You can turn your microphone and camera off at any time, or join without them.
          </p>
        </div>
      </Card>

      <Card className="lg:col-span-4 flex flex-col justify-between h-full">
        <div>
          <CardTitle className="mb-2">Room phases</CardTitle>
          <p className="text-sm text-fg-muted max-w-prose leading-relaxed">
            The host moves the session through Problem, Discussion and Solution, so the group knows what stage it is in.
          </p>
        </div>
        <p className="mt-4 text-xs text-fg-subtle">
          {['Problem', 'Discussion', 'Solution'].join(' · ')}
        </p>
      </Card>

      <Card className="lg:col-span-4 flex flex-col justify-between h-full">
        <div>
          <CardTitle className="mb-2">Study presence</CardTitle>
          <p className="text-sm text-fg-muted max-w-prose leading-relaxed">
            Share your availability and an optional activity so others in the room know when you are open to collaborate.
          </p>
        </div>
        <p className="mt-4 text-xs text-fg-subtle">
          {['Focusing', 'Available', 'Need help', 'Taking a break', 'Away'].join(' · ')}
        </p>
      </Card>

      <Card className="lg:col-span-12 flex flex-col lg:flex-row lg:items-center justify-between gap-4 md:gap-6 h-full">
        <div>
          <CardTitle className="mb-2">
            Dashboard, profile, and achievements
          </CardTitle>
          <p className="text-sm text-fg-muted max-w-prose leading-relaxed">
            Keep track of your sessions with a dashboard, a personal profile, and achievements as you go.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={currentUser ? onStart : onOpenLogin}
          className="self-start lg:self-center"
        >
          Browse Rooms
        </Button>
      </Card>
    </div>
  </section>
);

export default LandingFeatures;
