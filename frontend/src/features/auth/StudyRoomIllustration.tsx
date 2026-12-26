import React from 'react';
import { Check, CheckCircle2, Coffee, HelpCircle, Target } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';

/**
 * Living, decorative study room composition built from Nexus design tokens.
 * Shows a live room with warm/teal study tiles, a shared Pomodoro timer ring,
 * and session goals. No people's names, statistics, or quotes; aria-hidden.
 */
export const StudyRoomIllustration: React.FC = () => {
  const prefersReduced = useReducedMotion();

  return (
    <motion.div
      data-testid="auth-room-illustration"
      aria-hidden="true"
      initial={prefersReduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={prefersReduced ? { duration: 0 } : { duration: 0.3 }}
      className="w-[110%]"
    >
      {/* Main study room window */}
      <div className="rounded-2xl bg-surface border border-line overflow-hidden">
        {/* Room top bar */}
        <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="size-2.5 rounded-full bg-primary shrink-0" />
            <span className="text-sm font-bold text-fg truncate">
              Evening study session
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <span className="px-2 py-1 rounded-full bg-primary-tint text-primary text-xs font-bold">
              Problem
            </span>
            <span className="px-2 py-1 rounded-full bg-surface-2 text-fg-muted text-xs">
              Discussion
            </span>
            <span className="px-2 py-1 rounded-full bg-surface-2 text-fg-muted text-xs">
              Solution
            </span>
          </div>
        </div>

        {/* 2x2 warm and teal study tiles */}
        <div className="p-4 pb-12 grid grid-cols-2 gap-3">
          {/* Tile 1: Active warm focus */}
          <div className="rounded-xl bg-primary-tint border border-primary p-4 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="size-10 rounded-full bg-surface-1 flex items-center justify-center text-primary shrink-0">
                <Target size={18} />
              </div>
              <span className="px-2 py-1 rounded-full bg-surface-1 text-primary text-xs font-bold">
                Focusing
              </span>
            </div>
            <p className="text-xs font-bold text-fg">
              Practice quiz
            </p>
          </div>

          {/* Tile 2: Teal break */}
          <div className="rounded-xl bg-accent-tint border border-line p-4 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="size-10 rounded-full bg-surface-1 flex items-center justify-center text-accent shrink-0">
                <Coffee size={18} />
              </div>
              <span className="px-2 py-1 rounded-full bg-surface-1 text-accent text-xs font-bold">
                Taking a break
              </span>
            </div>
            <p className="text-xs font-bold text-fg">
              Chapter 4 notes
            </p>
          </div>

          {/* Tile 3: Warm question */}
          <div className="rounded-xl bg-surface-2 border border-line p-4 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="size-10 rounded-full bg-primary-tint flex items-center justify-center text-primary shrink-0">
                <HelpCircle size={18} />
              </div>
              <span className="px-2 py-1 rounded-full bg-surface-1 text-fg-muted text-xs">
                Need help
              </span>
            </div>
            <p className="text-xs text-fg-muted">
              Essay outline
            </p>
          </div>

          {/* Tile 4: Teal/success available */}
          <div className="rounded-xl bg-success-tint border border-line p-4 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="size-10 rounded-full bg-surface-1 flex items-center justify-center text-success shrink-0">
                <CheckCircle2 size={18} />
              </div>
              <span className="px-2 py-1 rounded-full bg-surface-1 text-success text-xs font-bold">
                Available
              </span>
            </div>
            <p className="text-xs font-bold text-fg">
              Reading notes
            </p>
          </div>
        </div>
      </div>

      {/* Overlapping foreground card: Shared Pomodoro Timer + Session Goals */}
      <div className="-mt-8 ml-6 mr-12 rounded-2xl bg-surface-1 border border-line p-4 grid grid-cols-12 gap-4 items-center relative">
        {/* Shared Timer Ring */}
        <div className="col-span-5 flex items-center gap-3 pr-3 border-r border-line">
          <div className="relative size-16 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 64 64" className="size-16 -rotate-90" fill="none">
              <circle
                cx="32"
                cy="32"
                r="27"
                stroke="var(--color-surface-3)"
                strokeWidth="5"
              />
              <circle
                cx="32"
                cy="32"
                r="27"
                stroke="var(--color-primary)"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray="124 170"
              />
            </svg>
            <span className="absolute text-xs font-bold text-primary">
              Focus
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-xl font-bold tabular-nums text-fg leading-none mb-1">
              18:24
            </p>
            <p className="text-xs text-accent whitespace-nowrap">
              Break next
            </p>
          </div>
        </div>

        {/* Session Goals */}
        <div className="col-span-7 space-y-2">
          <div className="flex items-center gap-2">
            <span className="size-5 rounded-full bg-success-tint text-success flex items-center justify-center shrink-0">
              <Check size={12} />
            </span>
            <span className="text-xs text-fg-muted truncate">
              Read chapter 4
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="size-5 rounded-full bg-success-tint text-success flex items-center justify-center shrink-0">
              <Check size={12} />
            </span>
            <span className="text-xs text-fg-muted truncate">
              Review vocabulary cards
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="size-5 rounded-full bg-primary-tint border border-primary text-primary flex items-center justify-center shrink-0">
              <Check size={12} />
            </span>
            <span className="text-xs font-bold text-fg truncate">
              Finish practice set
            </span>
          </div>
        </div>
      </div>
    </motion.div>
  );
};
