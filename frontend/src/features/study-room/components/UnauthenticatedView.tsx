import React from 'react';

interface UnauthenticatedViewProps {
  onRequireLogin?: () => void;
}

export const UnauthenticatedView: React.FC<UnauthenticatedViewProps> = ({ onRequireLogin }) => {
  return (
    <div className="min-h-[calc(100dvh-var(--topbar-h))] p-4 md:p-8">
      <div className="glass rounded-[32px] p-8 md:p-12 max-w-4xl mx-auto text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-blue-400 mb-4">Study Rooms</p>
        <h2 className="text-4xl md:text-5xl font-display font-bold mb-4">Login to enter live collaboration</h2>
        <p className="text-fg-muted max-w-2xl mx-auto mb-8">
          Sign in to join or create study rooms with realtime chat, voice, and camera.
        </p>
        <button
          type="button"
          onClick={onRequireLogin}
          className="px-8 py-3.5 rounded-full bg-[#B5B5FF] text-black font-semibold hover:bg-[#A5A5FF] transition-colors"
        >
          Open login
        </button>
      </div>
    </div>
  );
};
