import React from 'react';
import { Clock } from 'lucide-react';
import type { GroupLastSessionResponse } from '@nexus/contracts';
import { Card } from '../../components/ui/card';
import { formatMinutes } from '../progress';
import { BlockTitle, GreyLine, PartFailed, type PartStatus } from './parts';
import { PersonAvatar } from './PersonAvatar';
import { formatDay } from './rules';

type Session = NonNullable<GroupLastSessionResponse['lastSession']>;

interface LastSessionProps {
  lastSession: Session | null | undefined;
  status: PartStatus;
  onRetry: () => void;
}

function Facts({ session }: { session: Session }) {
  const minutes = Math.max(
    0,
    Math.round((Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 60_000),
  );
  const { goalsDone, goalsTotal, questions, participants, guestCount } = session;
  return (
    <>
      <p className="text-sm text-fg-muted">
        {formatDay(session.startedAt)} · {formatMinutes(minutes)}
      </p>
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
          <li key={person.userId} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
            <PersonAvatar person={person} />
            <span className="min-w-0 flex-1 truncate text-sm font-bold text-fg" title={person.displayName}>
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
    </>
  );
}

export const LastSession: React.FC<LastSessionProps> = ({
  lastSession,
  status,
  onRetry,
}) => (
  <Card className="space-y-4">
    <BlockTitle icon={Clock}>Last session</BlockTitle>
    {status === 'loading' && (
      <div className="space-y-2">
        <GreyLine />
        <GreyLine className="w-64" />
      </div>
    )}
    {status === 'failed' && <PartFailed onRetry={onRetry} />}
    {status === 'loaded' &&
      (lastSession ? (
        <Facts session={lastSession} />
      ) : (
        <p className="text-sm text-fg-muted max-w-prose">
          No session yet. The last one shows up here.
        </p>
      ))}
  </Card>
);
