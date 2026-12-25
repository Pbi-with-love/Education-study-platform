import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Clock } from 'lucide-react';
import type { GroupLastSessionResponse } from '@nexus/contracts';
import { formatMinutes } from '../progress';
import { PartFailed, type PartStatus } from './parts';
import { PersonAvatar } from './PersonAvatar';
import { useMediaQuery } from './useMediaQuery';

type Session = NonNullable<GroupLastSessionResponse['lastSession']>;

interface PinnedSessionProps {
  lastSession: Session | null | undefined;
  status: PartStatus;
  onRetry: () => void;
}

function formatShortDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export const PinnedSession: React.FC<PinnedSessionProps> = ({
  lastSession,
  status,
  onRetry,
}) => {
  const isNarrow = useMediaQuery('(max-width: 639px)', false);
  const [open, setOpen] = useState(!isNarrow);

  if (status === 'loading') return null;

  if (status === 'failed') {
    return (
      <div className="shrink-0 border-b border-line bg-surface-2 px-4 py-2">
        <PartFailed onRetry={onRetry} />
      </div>
    );
  }

  if (!lastSession) return null;

  const minutes = Math.max(
    0,
    Math.round((Date.parse(lastSession.endedAt) - Date.parse(lastSession.startedAt)) / 60_000),
  );
  const minutesText = minutes >= 60 ? formatMinutes(minutes) : `${minutes} min`;
  const peopleCount = lastSession.participants.length + lastSession.guestCount;
  const summary = `Last session: ${formatShortDay(lastSession.startedAt)}, ${minutesText}, ${peopleCount} ${peopleCount === 1 ? 'person' : 'people'}`;
  const { goalsDone, goalsTotal, questions, participants, guestCount } = lastSession;

  return (
    <div className="shrink-0 border-b border-line bg-surface-2 px-3 sm:px-4 py-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl text-left text-xs sm:text-sm font-bold text-fg enabled:hover:text-primary"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Clock size={16} className="shrink-0 text-accent" aria-hidden="true" />
          <span className="truncate tabular-nums">{summary}</span>
        </span>
        {open ? (
          <ChevronUp size={18} className="shrink-0 text-fg-muted" aria-hidden="true" />
        ) : (
          <ChevronDown size={18} className="shrink-0 text-fg-muted" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div className="mt-2 max-h-60 space-y-3 overflow-y-auto border-t border-line pt-3">
          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-fg-muted">Goals</dt>
              <dd className="font-bold text-fg">
                {goalsTotal ? `${goalsDone} of ${goalsTotal} done` : 'No goals were set.'}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Questions</dt>
              <dd className="font-bold text-fg">
                {questions.total
                  ? `${questions.answered} of ${questions.total} answered`
                  : 'No questions were asked.'}
              </dd>
            </div>
          </dl>

          <ul className="divide-y divide-line">
            {participants.map((person) => (
              <li key={person.userId} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
                <PersonAvatar person={person} />
                <span
                  className="min-w-0 flex-1 truncate text-sm font-bold text-fg"
                  title={person.displayName}
                >
                  {person.displayName}
                </span>
                <span className="shrink-0 text-sm tabular-nums text-fg-muted">
                  {person.focusMinutes} min focused
                </span>
              </li>
            ))}
          </ul>

          {guestCount > 0 && (
            <p className="text-sm text-fg-muted">
              and {guestCount} {guestCount === 1 ? 'guest' : 'guests'}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
