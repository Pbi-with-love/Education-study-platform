import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { FollowEntry, Person } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { errorText } from '../../lib/errors';
import { LoadFailed } from '../progress';
import { ActionError, LoadMore, RowsSkeleton } from './parts';
import { PersonRow } from './PersonRow';
import { removeWarning } from './rules';
import { useFollowList, useSharesNothing } from './state/useFollowList';
import { useLeavingRows } from './state/useLeavingRows';
import { useSocialCommand, type SocialCommand } from './state/useSocialCommand';

const SINCE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

/** The commands of one list: the row's focus and status, and the reason when one fails. */
function useRows(entries: FollowEntry[]) {
  const rows = useLeavingRows(entries.map((entry) => entry.person.userId));
  const { run, busyIds } = useSocialCommand();
  const [error, setError] = useState('');

  async function send(command: SocialCommand, userId: string, message: string) {
    setError('');
    rows.expect(userId, message);
    const result = await run(command, userId);
    if (result && !result.ok) {
      rows.keep();
      setError(result.message);
    }
    return result;
  }

  return { ...rows, busyIds, error, send };
}

function FollowList({
  list,
  rows,
  empty,
  action,
}: {
  list: ReturnType<typeof useFollowList>;
  rows: ReturnType<typeof useRows>;
  empty: ReactNode;
  action: (person: Person, busy: boolean) => ReactNode;
}) {
  const { query, entries } = list;
  return (
    <div ref={rows.panelRef} tabIndex={-1} data-people-panel className="space-y-4 rounded-2xl">
      <p role="status" className={rows.status ? 'text-sm text-fg-muted' : 'sr-only'}>
        {rows.status}
      </p>
      {rows.error && <ActionError message={rows.error} />}
      {!query.data ? (
        query.isError ? (
          <LoadFailed
            message={errorText(query.error)}
            onRetry={() => void query.refetch()}
            isRetrying={query.isFetching}
          />
        ) : (
          <RowsSkeleton label="Loading people." />
        )
      ) : entries.length === 0 ? (
        empty
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {entries.map(({ person, since }) => (
              <PersonRow
                key={person.userId}
                person={person}
                action={action(person, rows.busyIds.has(person.userId))}
              >
                <p className="text-xs text-fg-subtle">since {SINCE.format(new Date(since))}</p>
              </PersonRow>
            ))}
          </ul>
        </Card>
      )}
      {query.hasNextPage && (
        <LoadMore busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()} />
      )}
    </div>
  );
}

const EMPTY_TEXT = 'text-sm text-fg-muted max-w-prose';

export function FollowingList() {
  const list = useFollowList('following');
  const rows = useRows(list.entries);
  return (
    <FollowList
      list={list}
      rows={rows}
      empty={
        <Card>
          <p className={EMPTY_TEXT}>You follow nobody yet.</p>
        </Card>
      }
      action={(person, busy) => (
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          aria-label={`Unfollow ${person.displayName}`}
          onClick={() =>
            void rows.send('unfollow', person.userId, `You don't follow ${person.displayName} any more.`)
          }
        >
          Unfollow
        </Button>
      )}
    />
  );
}

function Followers() {
  const list = useFollowList('followers');
  const rows = useRows(list.entries);
  const sharesNothing = useSharesNothing();
  const [asking, setAsking] = useState<Person | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  return (
    <>
      <FollowList
        list={list}
        rows={rows}
        empty={
          <Card className="space-y-3">
            <p className={EMPTY_TEXT}>Nobody follows you yet.</p>
            {sharesNothing && (
              <>
                <p className={EMPTY_TEXT}>People can follow you once you share something.</p>
                <Link
                  to="/settings#sharing"
                  className="inline-flex min-h-11 items-center rounded-xl border border-control bg-surface-2 px-4 text-base font-bold text-fg hover:bg-surface-2-hover active:bg-surface-2-active"
                >
                  What I share
                </Link>
              </>
            )}
          </Card>
        }
        action={(person, busy) => (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            aria-label={`Remove ${person.displayName}`}
            onClick={(event) => {
              triggerRef.current = event.currentTarget;
              setAsking(person);
            }}
          >
            Remove
          </Button>
        )}
      />
      <ConfirmDialog
        open={asking !== null}
        title="Remove from my followers"
        text={asking ? removeWarning(asking.displayName) : ''}
        confirmLabel="Remove"
        busyLabel="Removing..."
        onConfirm={async () => {
          if (!asking) return { ok: false, message: '' };
          const result = await rows.send(
            'remove',
            asking.userId,
            `You don't let ${asking.displayName} follow you.`,
          );
          return result ?? { ok: false, message: '' };
        }}
        onClose={() => setAsking(null)}
        onAfterCloseFocus={() => {
          if (triggerRef.current?.isConnected && !triggerRef.current.disabled) triggerRef.current.focus();
          else rows.refocus();
        }}
      />
    </>
  );
}

/** Shown only while there is someone, or when this list alone could not be loaded. */
function RemovedPeople() {
  const list = useFollowList('removed');
  const rows = useRows(list.entries);
  const failed = list.query.isError && !list.query.data;
  const isShown = failed || list.entries.length > 0 || rows.status !== '';

  if (!isShown) return null;

  return (
    <section className="space-y-4">
      <h3 className="text-xl font-display font-bold text-fg">People who can't follow you</h3>
      <FollowList
        list={list}
        rows={rows}
        empty={null}
        action={(person, busy) => (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            aria-label={`Allow again ${person.displayName}`}
            onClick={() =>
              void rows.send('allow', person.userId, "They may follow you again, but don't yet.")
            }
          >
            Allow again
          </Button>
        )}
      />
    </section>
  );
}

export function FollowersList() {
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <p className="text-sm text-fg-muted max-w-prose">
          Only you see this list. Nexus does not notify you about new followers.
        </p>
        <Followers />
      </div>
      <RemovedPeople />
    </div>
  );
}
