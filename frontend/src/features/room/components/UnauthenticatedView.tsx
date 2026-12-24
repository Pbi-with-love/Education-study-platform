import React from 'react';
import { Page } from '../../../components/layout/Page';
import { Button } from '../../../components/ui/button';
import { Card } from '../../../components/ui/card';

interface UnauthenticatedViewProps {
  onRequireLogin?: () => void;
}

export const UnauthenticatedView: React.FC<UnauthenticatedViewProps> = ({ onRequireLogin }) => {
  return (
    <Page className="pt-12 md:pt-16">
      <Card className="max-w-[560px] mx-auto space-y-6">
        <div className="space-y-2">
          <p className="text-sm text-fg-muted">Study Rooms</p>
          <h2 className="text-2xl font-display font-bold text-fg">
            Login to enter live collaboration
          </h2>
          <p className="text-sm text-fg-muted max-w-prose">
            Sign in to join or create study rooms with realtime chat, voice, and camera.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <Button
            type="button"
            variant="default"
            onClick={onRequireLogin}
            className="w-full sm:w-auto"
          >
            Open login
          </Button>
        </div>
      </Card>
    </Page>
  );
};
