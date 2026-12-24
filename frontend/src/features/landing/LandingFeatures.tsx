import React from 'react';
import {
  Activity,
  Clock,
  Layers,
  MessageSquare,
  Trophy,
  Video,
} from 'lucide-react';
import type { AuthUser } from '@nexus/contracts';
import { Button } from '../../components/ui/button';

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
  <section className="py-24 px-6 md:px-12 max-w-7xl mx-auto text-center">
    <div className="mb-16">
      <h2 className="text-4xl md:text-6xl font-display font-bold mb-6">
        What is inside a study room
      </h2>
      <p className="text-fg-muted max-w-2xl mx-auto">
        Everything you need to run a focused session with a small group.
      </p>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-12 gap-6 text-left">
      <div className="md:col-span-8 glass rounded-[32px] p-8 md:p-10 flex flex-col justify-between">
        <div className="w-12 h-12 rounded-2xl bg-blue-500/20 flex items-center justify-center mb-8">
          <MessageSquare size={24} className="text-blue-400" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-2xl md:text-3xl font-bold mb-4">Live study rooms</h3>
          <p className="text-fg-muted max-w-xl mb-6 leading-relaxed">
            Join a room with live chat and emoji reactions so everyone can share notes and react as you work through material together.
          </p>
          <div className="flex flex-wrap gap-3">
            {['Live chat', 'Emoji reactions'].map((tag) => (
              <span
                key={tag}
                className="px-4 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs font-semibold uppercase tracking-wider text-fg-muted"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="md:col-span-4 bg-[#B5B5FF] rounded-[32px] p-8 md:p-10 text-black flex flex-col justify-between">
        <div className="w-12 h-12 rounded-2xl bg-black/10 flex items-center justify-center mb-8">
          <Clock size={24} aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-2xl font-bold mb-4">Shared Pomodoro timer</h3>
          <p className="text-black/80 text-sm leading-relaxed">
            Run one Pomodoro timer for the whole room so everyone starts and pauses breaks on the same clock.
          </p>
        </div>
      </div>

      <div className="md:col-span-4 glass rounded-[32px] p-8 md:p-10 flex flex-col justify-between">
        <div className="w-12 h-12 rounded-2xl bg-blue-500/20 flex items-center justify-center mb-8">
          <Video size={24} className="text-blue-400" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-2xl font-bold mb-4">Camera and microphone</h3>
          <p className="text-fg-muted text-sm leading-relaxed">
            Turn on your microphone and camera if you want them, or stay muted while you study.
          </p>
        </div>
      </div>

      <div className="md:col-span-4 glass rounded-[32px] p-8 md:p-10 flex flex-col justify-between">
        <div className="w-12 h-12 rounded-2xl bg-blue-500/20 flex items-center justify-center mb-8">
          <Layers size={24} className="text-blue-400" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-2xl font-bold mb-4">Room phases</h3>
          <p className="text-fg-muted text-sm leading-relaxed mb-6">
            Move a session through Problem, Discussion, and Solution so the group knows what stage it is in.
          </p>
          <div className="flex flex-wrap gap-2">
            {['Problem', 'Discussion', 'Solution'].map((tag) => (
              <span
                key={tag}
                className="px-3 py-1 rounded-full bg-white/5 border border-white/10 text-xs font-semibold uppercase tracking-wider text-fg-muted"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="md:col-span-4 glass rounded-[32px] p-8 md:p-10 flex flex-col justify-between">
        <div className="w-12 h-12 rounded-2xl bg-blue-500/20 flex items-center justify-center mb-8">
          <Activity size={24} className="text-blue-400" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-2xl font-bold mb-4">Study status</h3>
          <p className="text-fg-muted text-sm leading-relaxed mb-6">
            Set your status to coding, reading, or stuck so others in the room can see what you are doing.
          </p>
          <div className="flex flex-wrap gap-2">
            {['Coding', 'Reading', 'Stuck'].map((tag) => (
              <span
                key={tag}
                className="px-3 py-1 rounded-full bg-white/5 border border-white/10 text-xs font-semibold uppercase tracking-wider text-fg-muted"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="md:col-span-12 glass rounded-[32px] p-8 md:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-start gap-5">
          <div className="w-12 h-12 rounded-2xl bg-blue-500/20 flex items-center justify-center shrink-0">
            <Trophy size={24} className="text-blue-400" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-2xl font-bold mb-2">
              Dashboard, profile, and achievements
            </h3>
            <p className="text-fg-muted text-sm max-w-2xl leading-relaxed">
              Keep track of your sessions with a dashboard, a personal profile, and achievements as you go.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={currentUser ? onStart : onOpenLogin}
          className="h-auto min-h-11 px-6 py-3 rounded-xl font-bold text-sm cursor-pointer self-start md:self-center"
        >
          Browse Rooms
        </Button>
      </div>
    </div>
  </section>
);

export default LandingFeatures;
