import { Loader2 } from 'lucide-react';
import type { Note } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { formatDateLabel } from '../../lib/date';
import { contributorName } from '../notes';
import { noteChoiceReason } from './rules';
import type { useNoteChoice } from './state/useNoteChoice';

export function NotePicker({
  choice, disabled, notes = choice.notes, postId,
}: {
  choice: ReturnType<typeof useNoteChoice>;
  disabled: boolean;
  notes?: Note[];
  postId?: string;
}) {
  const { query, ids, toggle, missingCount } = choice;
  const full = ids.length >= 10;
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3" aria-describedby="post-note-count">
      <legend className="text-sm font-bold">Notes to quote</legend>
      <p id="post-note-count" className="text-sm text-fg-muted">
        {ids.length} of 10{full ? '. You can quote 10 notes.' : ''}
      </p>
      {missingCount > 0 && (
        <p role="status" className="text-sm text-fg-muted">
          {missingCount === 1 ? '1 note is no longer there.' : `${missingCount} notes are no longer there.`}
        </p>
      )}
      {query.isPending && (
        <div role="status" className="flex items-center justify-center gap-2 py-4 text-sm text-fg-muted">
          <Loader2 className="animate-spin" size={20} aria-hidden="true" />
          Loading notes.
        </div>
      )}
      {query.data && !notes.length && (
        <p className="text-sm text-fg-muted">You need at least one note. Pin a message in a room or a group chat first.</p>
      )}
      {!!notes.length && (
        <div className="max-h-96 overflow-y-auto divide-y divide-line">
          {notes.map((note) => {
            const checked = ids.includes(note.id);
            const reason = noteChoiceReason(note, postId);
            return (
              <label key={note.id} className="flex min-h-11 items-start gap-3 p-3 rounded-lg has-[input:enabled]:hover:bg-surface-2">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled || (!checked && (full || Boolean(reason)))}
                  className="size-5 shrink-0 accent-primary"
                  onChange={() => toggle(note.id)}
                />
                <span className="min-w-0 space-y-1 text-sm [overflow-wrap:anywhere]">
                  <span className="block line-clamp-4 whitespace-pre-wrap">{note.body}</span>
                  <span className="block text-xs text-fg-muted">
                    {contributorName(note.contributor)}, {formatDateLabel(note.saidAt)}
                  </span>
                  {reason && <span className="block text-fg-muted">{reason}</span>}
                </span>
              </label>
            );
          })}
        </div>
      )}
      {query.isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-danger-tint p-3 text-sm text-danger">
          <span>Could not load this.</span>
          <Button type="button" variant="secondary" disabled={query.isFetching}
            onClick={() => void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())}>Try again</Button>
        </div>
      ) : query.hasNextPage && (
        <Button type="button" variant="secondary" disabled={disabled || query.isFetching} onClick={() => void query.fetchNextPage()}>
          {query.isFetchingNextPage ? 'Loading...' : 'Load more'}
        </Button>
      )}
    </fieldset>
  );
}
