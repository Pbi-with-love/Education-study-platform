import { useEffect, useId, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { formatWeek } from '../../lib/date';
import { formatMinutes } from '../progress';
import { parseGoal } from './challenge';
import { BlockTitle, GreyLine, PartFailed } from './parts';
import { useGroupCommands } from './useGroupCommands';
import { useGroupWeek } from './useWeekAndChallenge';

const INVALID_GOAL = 'Enter a whole number from 30 to 2400.';

export function WeekGoal({ groupId, owner }: { groupId: string; owner: boolean }) {
  const query = useGroupWeek(groupId);
  const { busyKey, run, mounted } = useGroupCommands();
  const [dialog, setDialog] = useState<{ hasGoal: boolean } | null>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  const week = query.isError ? undefined : query.data?.week;
  const goal = week?.goalMinutes;
  const minutes = parseGoal(value);
  const startsAt = query.data?.week.startsAt;
  const goalMinutes = query.data?.week.goalMinutes;
  const previousStatus = useRef({ startsAt, goalMinutes, text: '' });

  useEffect(() => {
    const previous = previousStatus.current;
    const changed = previous.startsAt !== startsAt || previous.goalMinutes !== goalMinutes;
    // Keep an announcement made in the same update as the new server state.
    if (changed && status && status === previous.text) setStatus('');
    previousStatus.current = { startsAt, goalMinutes, text: status };
  }, [startsAt, goalMinutes, status]);

  useEffect(() => {
    if (dialog && !owner && !busyKey) {
      setDialog(null);
      setStatus('Your role in this group has changed.');
    }
  }, [dialog, owner, busyKey]);

  function open() {
    setStatus('');
    setError('');
    setValue(goal == null ? '' : String(goal));
    setDialog({ hasGoal: goal != null });
  }

  async function submit(next: number | null | undefined) {
    if (next === undefined) {
      setError(INVALID_GOAL);
      field.current?.focus();
      return;
    }
    setError('');
    const result = await run(next === null ? 'remove' : 'save', () => query.save(next), (error) => {
      const code = (error as { code?: string } | null)?.code;
      if (code === 'NOT_OWNER') return 'Only the owner can do this.';
      if (code === 'INVALID_INPUT') return INVALID_GOAL;
      return 'Something went wrong. Please try again.';
    });
    if (!mounted.current) return;
    if (result.ok) {
      setStatus(next === null ? 'Goal removed.' : 'Goal saved.');
      setDialog(null);
    } else if (result.message) {
      setError(result.message);
      field.current?.focus();
    }
  }

  return (
    <Card className="flex flex-col gap-4">
      <BlockTitle icon={CalendarDays} ref={heading}>This week</BlockTitle>
      {query.isError && <PartFailed onRetry={() => void query.refetch()} />}
      {query.isPending && <GreyLine />}
      {week && (
        <>
          <div className="space-y-2">
            <p className="text-sm text-fg-muted">{formatWeek(week.startsAt, week.endsAt, week.timeZone)}, {week.timeZone}</p>
            <p className="text-base font-bold tabular-nums">{formatMinutes(week.minutes)} of timer time together{goal != null && ` of ${formatMinutes(goal)}`}</p>
            {goal != null && (
              <>
                <div className="h-2 overflow-hidden rounded-full bg-surface-3" aria-hidden="true">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, 100 * week.minutes / goal)}%` }} />
                </div>
                {week.minutes >= goal && <p className="text-sm text-fg-muted">Goal reached.</p>}
              </>
            )}
          </div>
          {owner ? (
            <Button ref={action} type="button" className="self-start" variant={goal == null ? 'soft' : 'secondary'} onClick={open}>
              {goal == null ? 'Set a weekly goal' : 'Change goal'}
            </Button>
          ) : goal == null && <p className="text-sm text-fg-muted">No weekly goal. The owner can set one.</p>}
        </>
      )}
      <p className="text-xs text-fg-muted max-w-prose">
        This is the time a completed focus timer ran in your group's room while at least two members were there. It is time on the clock: 25 minutes with two people or with ten are both 25 minutes. Nobody's own minutes are shown.
      </p>
      <p role="status" className="text-sm text-fg-muted empty:sr-only">{status}</p>
      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open && !busyKey) setDialog(null); }}>
        <DialogContent
          aria-describedby={`${id}-duration`}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (action.current ?? heading.current)?.focus();
          }}
        >
          <DialogTitle>{dialog?.hasGoal ? 'Change goal' : 'Set a weekly goal'}</DialogTitle>
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(minutes); }}>
            <div className="space-y-2">
              <Label htmlFor={id}>Minutes per week</Label>
              <Input ref={field} id={id} inputMode="numeric" value={value} readOnly={Boolean(busyKey)}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? `${id}-error` : undefined}
                onChange={(event) => { setValue(event.target.value); setError(''); }}
              />
              {error && <p id={`${id}-error`} role="alert" className="text-sm text-danger">{error}</p>}
              {minutes !== undefined && <p className="text-sm text-fg-muted">That is {formatMinutes(minutes)}.</p>}
              <p id={`${id}-duration`} className="text-sm text-fg-muted">It stays for the following weeks until you change it.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={Boolean(busyKey)}>{busyKey === 'save' ? 'Saving...' : 'Save'}</Button>
              <Button type="button" variant="secondary" disabled={Boolean(busyKey)} onClick={() => setDialog(null)}>Cancel</Button>
              {dialog?.hasGoal && <Button type="button" variant="secondary" disabled={Boolean(busyKey)} onClick={() => void submit(null)}>{busyKey === 'remove' ? 'Saving...' : 'Remove goal'}</Button>}
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
