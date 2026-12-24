import React from 'react';
import { Button } from '../../../components/ui/button';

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
    <div className="min-h-[calc(100dvh-var(--topbar-h))] p-4 md:p-8">
      <div className="glass rounded-[32px] p-8 md:p-12 max-w-4xl mx-auto text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-blue-400 mb-4">Study Room</p>
        <h2 className="text-3xl sm:text-4xl md:text-5xl font-display font-bold mb-4">
          Ready to join this room?
        </h2>
        <p className="text-fg-muted max-w-2xl mx-auto mb-8">
          Joining connects you to live chat, voice, and camera. Nothing starts until you click below.
        </p>

        {errorMessage && (
          <div
            role="alert"
            className="mb-6 max-w-xl mx-auto rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
          >
            {errorMessage}
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <Button
            type="button"
            variant="default"
            disabled={isJoining}
            onClick={onJoin}
            className="h-auto px-8 py-3.5 rounded-full text-base disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isJoining ? 'Joining...' : 'Join room'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={onBackToRooms}
            className="h-auto px-8 py-3.5 rounded-full border-white/15 text-white text-base"
          >
            Back to rooms
          </Button>
        </div>
      </div>
    </div>
  );
};
