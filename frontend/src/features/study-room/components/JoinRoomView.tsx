import React from 'react';
import { AlertCircle } from 'lucide-react';
import { Page } from '../../../components/layout/Page';
import { Button } from '../../../components/ui/button';
import { Card } from '../../../components/ui/card';

interface JoinRoomViewProps {
  isJoining: boolean;
  errorMessage: string;
  onJoin: () => void;
  onBackToRooms: () => void;
}

export const JoinRoomView: React.FC<JoinRoomViewProps> = ({
  isJoining,
  errorMessage,
  onJoin,
  onBackToRooms,
}) => {
  return (
    <Page className="pt-12 md:pt-16">
      <Card className="max-w-[560px] mx-auto space-y-6">
        <div className="space-y-2">
          <p className="text-sm text-fg-muted">Study Room</p>
          <h2 className="text-2xl font-display font-bold text-fg">Ready to join this room?</h2>
          <p className="text-sm text-fg-muted max-w-prose">
            Joining connects you to live chat, voice, and camera. Nothing starts until you click below.
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl bg-danger-tint text-danger p-4 flex items-start gap-3 text-sm"
          >
            <AlertCircle size={18} className="shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <Button
            type="button"
            variant="default"
            disabled={isJoining}
            onClick={onJoin}
            className="w-full sm:w-auto"
          >
            {isJoining ? 'Joining...' : 'Join room'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={onBackToRooms}
            className="w-full sm:w-auto"
          >
            Back to rooms
          </Button>
        </div>
      </Card>
    </Page>
  );
};
