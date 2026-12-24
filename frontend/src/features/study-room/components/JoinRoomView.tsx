import React from 'react';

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
    <div className="min-h-[calc(100vh-80px)] p-4 md:p-8">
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
          <button
            type="button"
            disabled={isJoining}
            onClick={onJoin}
            className="px-8 py-3.5 rounded-full bg-[#B5B5FF] text-black font-semibold hover:bg-[#A5A5FF] transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isJoining ? 'Joining...' : 'Join room'}
          </button>
          <button
            type="button"
            onClick={onBackToRooms}
            className="px-8 py-3.5 rounded-full border border-white/15 bg-white/5 text-white font-semibold hover:bg-white/10 transition-colors"
          >
            Back to rooms
          </button>
        </div>
      </div>
    </div>
  );
};
