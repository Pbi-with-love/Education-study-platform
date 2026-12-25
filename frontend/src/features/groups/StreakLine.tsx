import React from 'react';
import type { GroupStreakResponse } from '@nexus/contracts';
import { GreyLine, PartFailed } from './parts';
import { streakText } from './rules';

interface StreakLineProps {
  memberLine: string;
  timeZone: string;
  streak: GroupStreakResponse['streak'] | undefined;
  failed: boolean;
  onRetry: () => void;
}

/** The second line under the name, and the rule behind the number. A grid child of the header. */
export const StreakLine: React.FC<StreakLineProps> = ({ memberLine, timeZone, streak, failed, onRetry }) => {
  const words = streak && !failed ? streakText(streak) : null;
  return (
    <>
      <div className="col-start-2 flex min-h-5 flex-col items-start text-sm text-fg-muted sm:flex-row sm:items-center sm:gap-x-2">
        <span>{memberLine}</span>
        {words && (
          <>
            <span aria-hidden="true" className="hidden sm:inline">
              ·
            </span>
            <span>{words.text}</span>
          </>
        )}
        {!words && !failed && <GreyLine className="w-24" />}
      </div>
      <div className="col-span-3 space-y-1 sm:col-span-2 sm:col-start-2">
        {failed && <PartFailed message="Could not load the streak." onRetry={onRetry} />}
        {words?.stillOpen && <p className="text-sm text-fg">This week is still open.</p>}
        <p className="text-xs text-fg-muted max-w-prose">
          A week counts when at least two members study together for 10 minutes in one session of
          this group. Weeks start on Monday, {timeZone}.
        </p>
      </div>
    </>
  );
};
