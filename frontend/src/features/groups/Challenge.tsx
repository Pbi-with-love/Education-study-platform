import { useRef } from 'react';
import { Handshake } from 'lucide-react';
import type { Group, GroupChallenge } from '@nexus/contracts';
import { Card } from '../../components/ui/card';
import { formatMoment } from '../../lib/date';
import { formatMinutes } from '../progress';
import { outcomeText, showTotals } from './challenge';
import { GroupLogo } from './GroupLogo';
import { BlockTitle, GreyLine, PartFailed } from './parts';
import { useGroupChallenge } from './useWeekAndChallenge';

type GroupIdentity = Pick<Group, 'id' | 'name' | 'icon' | 'color'>;

function ChallengeDetails({ challenge, group }: { challenge: GroupChallenge; group: GroupIdentity }) {
  const { startsAt, endsAt, state, asOf, us, them, ourMinutesNow } = challenge;
  const totals = showTotals(challenge);
  const dates = state === 'stopped'
    ? `Started ${formatMoment(startsAt)}`
    : `${state === 'running' ? 'Runs' : 'Ran'} from ${formatMoment(startsAt)} to ${formatMoment(endsAt)}`;
  const result = outcomeText(challenge);

  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-muted">{dates}</p>
      <ul className="divide-y divide-line">
        {[{ ...group, minutes: us.minutes }, them].map(({ name, icon, color, minutes }, index) => (
          <li key={index} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
            <GroupLogo icon={icon} color={color} size="sm" />
            <span className="min-w-0 flex-1 truncate text-sm font-bold" title={name}>{name}</span>
            {totals && <span className="shrink-0 text-sm tabular-nums">{formatMinutes(minutes)}</span>}
          </li>
        ))}
      </ul>
      {totals ? (
        <p className="text-sm text-fg-muted">
          Both totals are from {formatMoment(asOf)}.{state === 'running' && ' They are updated once a day, so nobody can tell when the other group studies.'}
        </p>
      ) : state === 'running' && (
        <p className="text-sm text-fg-muted">The first totals come 24 hours after the start.</p>
      )}
      {state === 'running' && ourMinutesNow !== null && (
        <p className="text-sm text-fg-muted tabular-nums">Your group so far: {formatMinutes(ourMinutesNow)}. Only your group sees this.</p>
      )}
      {result && <p className="text-sm text-fg-muted [overflow-wrap:anywhere]">{result}</p>}
    </div>
  );
}

export function Challenge({ group, owner }: { group: GroupIdentity; owner: boolean }) {
  const query = useGroupChallenge(group.id);
  const heading = useRef<HTMLHeadingElement>(null);

  return (
    <Card className="space-y-4">
      <BlockTitle icon={Handshake} ref={heading}>Challenge</BlockTitle>
      <p className="text-xs text-fg-muted max-w-prose">
        Two groups compare their timer time together for 7 days. At most 4 hours count per 24 hours. It measures the timer, not how hard anyone works.
      </p>
      {query.isPending && <GreyLine />}
      {query.isError && <PartFailed onRetry={() => void query.refetch()} />}
      {!query.isError && query.data && (
        query.data.challenge ? <ChallengeDetails challenge={query.data.challenge} group={group} /> : (
          <div className="space-y-2 text-sm text-fg-muted">
            <p>No challenge right now.</p>
            {!owner && <p>The owner can agree on one with another group.</p>}
          </div>
        )
      )}
    </Card>
  );
}
