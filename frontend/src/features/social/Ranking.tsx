import { Link } from 'react-router';
import { Card } from '../../components/ui/card';
import { formatWeek } from '../../lib/date';
import { formatMinutes, LoadFailed } from '../progress';
import { LINK_BUTTON, RowsSkeleton } from './parts';
import { PersonRow } from './PersonRow';
import { useRanking } from './state/useRanking';

export function Ranking() {
  const query = useRanking();
  if (query.isError) {
    return <LoadFailed message="Please try again in a moment." onRetry={() => void query.refetch()} isRetrying={query.isFetching} />;
  }

  const ranking = query.data?.ranking;
  if (!ranking) return <RowsSkeleton label="Loading ranking" />;
  if (!ranking.on) {
    return (
      <Card className="space-y-4">
        <p className="text-sm text-fg-muted max-w-prose">
          Compare focus time with friends who also want it. Friends are people who follow each other. It is off until you switch it on.
        </p>
        <Link className={LINK_BUTTON} to="/settings#sharing">What I share</Link>
      </Card>
    );
  }

  const { me, top, week } = ranking;
  if (!me) return <RowsSkeleton label="Loading ranking" />;
  return (
    <div className="space-y-4 md:space-y-6">
      <Card className="space-y-2">
        <p className="text-base font-bold tabular-nums">Your focus time this week: {formatMinutes(me.minutes)}</p>
        {me.place !== null && <p className="text-sm text-fg-muted">You are in place {me.place}.</p>}
      </Card>
      <Card>
        {top.length > 0 ? (
          <ol className="divide-y divide-line [&_a[title]>span]:truncate" role="list">
            {top.map(({ person, place, minutes, isMe }) => (
              <PersonRow key={person.userId} person={person}
                action={<span className="text-sm tabular-nums">{formatMinutes(minutes)}</span>}>
                <p className="text-xs text-fg-muted tabular-nums">Place {place}{isMe && ' · You'}</p>
              </PersonRow>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-fg-muted max-w-prose">
            No places this week yet. They show up when at least two people in this ranking have completed a focus timer, in any room, and the session has ended.
          </p>
        )}
      </Card>
      <div className="space-y-2 text-xs text-fg-muted max-w-prose">
        <p>Only places 1 to 3 are shown. What counts: completed focus timers in all rooms, private and group rooms too, after the session has ended, at most 4 hours a day. Friends see only the total, never where.</p>
        <p>This week: {formatWeek(week.startsAt, week.endsAt, 'UTC')}. It starts for everyone on Monday 00:00 UTC.</p>
      </div>
    </div>
  );
}
