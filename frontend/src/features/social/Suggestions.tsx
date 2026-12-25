import { useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Buddy, Person } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { errorText } from '../../lib/errors';
import { LoadFailed } from '../progress';
import { ActionError, LINK_BUTTON, RowsSkeleton } from './parts';
import { PersonRow } from './PersonRow';
import { emptySuggestions, nextSuggestionsLine, reasonTexts } from './rules';
import { useLeavingRows } from './state/useLeavingRows';
import { useSocialCommand, type SocialCommand } from './state/useSocialCommand';
import { useSuggestions } from './state/useSuggestions';

export function Suggestions() {
  const { query, buddies } = useSuggestions();
  const people: Buddy[] = buddies?.people ?? [];
  const rows = useLeavingRows(people.map((buddy) => buddy.person.userId));
  const { run, busyIds } = useSocialCommand();
  const [error, setError] = useState<{ userId: string; message: string } | null>(null);
  const [asking, setAsking] = useState<Person | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  async function send(command: SocialCommand, userId: string, message: string) {
    setError(null);
    rows.expect(userId, message);
    const result = await run(command, userId);
    if (result && !result.ok) {
      rows.keep(userId);
      setError({ userId, message: result.message });
    }
    return result;
  }

  if (!buddies) {
    return query.isError ? (
      <LoadFailed
        message={errorText(query.error)}
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    ) : (
      <RowsSkeleton label="Loading suggestions." />
    );
  }

  const empty = emptySuggestions(buddies.reason, buddies.nextAt);
  const nextLine = people.length > 0 ? nextSuggestionsLine(buddies.nextAt) : empty.nextLine;
  // The row of a failed command may be gone after the reload: the reason stays above the list.
  const isErrorRowGone = error && !people.some((buddy) => buddy.person.userId === error.userId);

  return (
    <div ref={rows.panelRef} tabIndex={-1} data-people-panel className="space-y-4 rounded-2xl">
      <p role="status" className={rows.status ? 'text-sm text-fg-muted' : 'sr-only'}>
        {rows.status}
      </p>
      {isErrorRowGone && <ActionError message={error.message} />}
      {people.length === 0 ? (
        <Card className="space-y-3">
          <p className="text-sm text-fg-muted max-w-prose">{empty.text}</p>
          {empty.actionTo && (
            <Link to={empty.actionTo} className={LINK_BUTTON}>
              {empty.actionLabel}
            </Link>
          )}
        </Card>
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {people.map((buddy) => {
              const { person } = buddy;
              const busy = busyIds.has(person.userId);
              return (
                <PersonRow
                  key={person.userId}
                  person={person}
                  isStacked
                  action={
                    <>
                      <Button
                        type="button"
                        variant="soft"
                        disabled={busy}
                        aria-label={`Follow ${person.displayName}`}
                        onClick={() =>
                          void send('follow', person.userId, `You follow ${person.displayName}.`)
                        }
                      >
                        Follow
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy}
                        aria-label={`Not for me ${person.displayName}`}
                        onClick={(event) => {
                          triggerRef.current = event.currentTarget;
                          setAsking(person);
                        }}
                      >
                        Not for me
                      </Button>
                    </>
                  }
                >
                  {reasonTexts(buddy).map((line) => (
                    <p key={line} className="text-sm text-fg-muted [overflow-wrap:anywhere]">
                      {line}
                    </p>
                  ))}
                  {error?.userId === person.userId && <ActionError message={error.message} />}
                </PersonRow>
              );
            })}
          </ul>
        </Card>
      )}
      {nextLine && <p className="text-sm text-fg-subtle">{nextLine}</p>}
      <ConfirmDialog
        open={asking !== null}
        title="Not for me"
        text={
          asking
            ? `${asking.displayName} is never suggested to you again. They are not told. This cannot be undone.`
            : ''
        }
        confirmLabel="Don't suggest"
        busyLabel="Saving..."
        onConfirm={async () => {
          if (!asking) return { ok: false, message: '' };
          const result = await send(
            'dismiss',
            asking.userId,
            `${asking.displayName} is not suggested to you again.`,
          );
          return result ?? { ok: false, message: '' };
        }}
        onClose={() => setAsking(null)}
        onAfterCloseFocus={() => {
          if (triggerRef.current?.isConnected && !triggerRef.current.disabled) triggerRef.current.focus();
          else rows.refocus();
        }}
      />
    </div>
  );
}
