import { useEffect, useRef, useState } from 'react';
import { Handshake } from 'lucide-react';
import type { Group, GroupChallenge } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { Card } from '../../components/ui/card';
import { formatMoment } from '../../lib/date';
import { formatMinutes } from '../progress';
import { outcomeText, showTotals } from './challenge.ts';
import { InviteChallengeDialog, UseChallengeCodeDialog } from './ChallengeDialogs';
import { GroupLogo } from './GroupLogo';
import { BlockTitle, GreyLine, PartFailed } from './parts';
import { challengeErrorText } from './texts';
import { useGroupCommands } from './useGroupCommands';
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

type OwnerDialog = 'invite' | 'code' | 'stop';

export function Challenge({ group, owner }: { group: GroupIdentity; owner: boolean }) {
  const query = useGroupChallenge(group.id);
  const { busyKey, run, mounted } = useGroupCommands();
  const [dialog, setDialog] = useState<OwnerDialog | null>(null);
  const [status, setStatus] = useState('');
  const activeDialog = useRef<OwnerDialog | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const answer = query.isError ? undefined : query.data;
  const running = answer?.challenge?.state === 'running';
  const challenge = query.data?.challenge;
  const previousStatus = useRef({ challenge: undefined as typeof challenge, text: '' });

  useEffect(() => {
    const previous = previousStatus.current;
    const changed = previous.challenge?.startsAt !== challenge?.startsAt ||
      previous.challenge?.state !== challenge?.state ||
      previous.challenge?.outcome !== challenge?.outcome;
    // Keep an announcement made in the same update as the new server state.
    if (changed && status && status === previous.text) setStatus('');
    previousStatus.current = { challenge, text: status };
  }, [challenge, status]);

  function close() {
    activeDialog.current = null;
    setDialog(null);
  }

  useEffect(() => {
    if (!dialog || busyKey) return;
    let message = '';
    if (!owner) message = 'Your role in this group has changed.';
    else if (answer && dialog === 'stop' && !running) message = 'This challenge is over.';
    else if (dialog !== 'stop' && running) message = 'Your group is in a challenge now.';
    if (message) {
      close();
      setStatus(message);
    }
  }, [answer, busyKey, dialog, owner, running]);

  function open(next: OwnerDialog, trigger: HTMLButtonElement) {
    activeDialog.current = next;
    opener.current = trigger;
    setStatus('');
    setDialog(next);
  }

  function returnFocus() {
    if (activeDialog.current) return;
    const trigger = opener.current;
    if (trigger?.isConnected && !trigger.disabled) trigger.focus();
    else heading.current?.focus();
  }

  async function stop() {
    const result = await run('stop', query.stop, challengeErrorText);
    if (result.ok && mounted.current) {
      opener.current = null;
      close();
      setStatus('Challenge stopped.');
    }
    return result;
  }

  const dialogProps = { busyKey, run, onClose: close, onAfterCloseFocus: returnFocus };

  return (
    <Card className="flex flex-col gap-4">
      <BlockTitle icon={Handshake} ref={heading}>Challenge</BlockTitle>
      <p className="text-xs text-fg-muted max-w-prose">
        Two groups compare their timer time together for 7 days. At most 4 hours count per 24 hours. It measures the timer, not how hard anyone works.
      </p>
      {query.isPending && <GreyLine />}
      {query.isError && <PartFailed onRetry={() => void query.refetch()} />}
      {answer && (
        <>
          {answer.challenge ? <ChallengeDetails challenge={answer.challenge} group={group} /> : (
            <div className="space-y-2 text-sm text-fg-muted">
              <p>No challenge right now.</p>
              {!owner && <p>The owner can agree on one with another group.</p>}
            </div>
          )}
          {owner && (
            <div className="flex flex-wrap gap-3">
              {running ? (
                <Button type="button" variant="ghost" className="px-0" disabled={Boolean(busyKey)} onClick={(event) => open('stop', event.currentTarget)}>Stop challenge</Button>
              ) : (
                <>
                  <Button type="button" variant="soft" disabled={Boolean(busyKey)} onClick={(event) => open('invite', event.currentTarget)}>Invite a group</Button>
                  <Button type="button" variant="secondary" disabled={Boolean(busyKey)} onClick={(event) => open('code', event.currentTarget)}>I have a code</Button>
                </>
              )}
            </div>
          )}
        </>
      )}
      <p role="status" className="text-sm text-fg-muted empty:sr-only">{status}</p>
      {dialog === 'invite' && (
        <InviteChallengeDialog {...dialogProps} link={owner ? answer?.link ?? null : null}
          loadFailed={query.isError} onRetry={() => void query.refetch()}
          make={query.make} withdraw={query.withdraw} />
      )}
      {dialog === 'code' && (
        <UseChallengeCodeDialog
          {...dialogProps}
          groupName={group.name}
          check={query.preview}
          accept={query.accept}
          onStarted={() => {
            if (activeDialog.current !== 'code') return;
            opener.current = null;
            close();
            setStatus('Challenge started.');
          }}
        />
      )}
      <ConfirmDialog
        open={dialog === 'stop'}
        title="Stop challenge?"
        text="It ends now for both groups, without a result. This cannot be undone."
        confirmLabel="Stop challenge"
        busyLabel="Stopping..."
        destructive={false}
        onConfirm={stop}
        onClose={close}
        onAfterCloseFocus={returnFocus}
      />
    </Card>
  );
}
