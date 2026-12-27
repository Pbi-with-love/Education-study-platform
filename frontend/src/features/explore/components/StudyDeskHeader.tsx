import React from 'react';
import type { AuthUser } from '@nexus/contracts';
import { StudyPlanEntry } from '../../study-plan';

export interface StudyDeskHeaderProps {
  currentUser: AuthUser | null;
}

/** Compact Study Café desk header for Explore with optional private plan entry. */
export const StudyDeskHeader: React.FC<StudyDeskHeaderProps> = ({ currentUser }) => (
  <header className="mb-4 md:mb-8 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 sm:items-end sm:gap-x-4">
    <h2 className="text-2xl md:text-3xl font-display font-bold text-fg">
      Explore the Network
    </h2>
    {currentUser ? (
      <div className="sm:row-span-2 sm:self-end shrink-0">
        <StudyPlanEntry key={currentUser.id} currentUser={currentUser} />
      </div>
    ) : null}
    <p className="col-span-2 sm:col-span-1 text-sm text-fg-muted max-w-prose flex items-center gap-2">
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-4 shrink-0 text-primary"
      >
        <path d="M5 19h14" />
        <path d="M8 19v-2h5v2" />
        <path d="M10.5 17V9l3-3 3.5 3.5-2.5 2.5" />
        <path d="M15.5 14v3a2 2 0 0 0 4 0v-3h-4Z" className="text-accent" />
      </svg>
      <span>Settle into a study seat or open your plan.</span>
    </p>
  </header>
);
