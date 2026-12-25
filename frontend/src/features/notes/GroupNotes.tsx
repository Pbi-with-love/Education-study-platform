import React from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { errorText } from '../../lib/errors';
import { LoadFailed } from '../progress';
import { NoteCard } from './NoteCard';
import { useGroupNotes } from './state/useNotes';

interface GroupNotesProps {
  groupId: string;
}

export const GroupNotes: React.FC<GroupNotesProps> = ({ groupId }) => {
  const {
    notes,
    isLoading,
    isError,
    isFetchNextPageError,
    isFetching,
    isFetchingNextPage,
    hasNextPage,
    error,
    refetch,
    fetchNextPage,
  } = useGroupNotes(groupId);

  if (isLoading) {
    return (
      <Card className="flex items-center justify-center gap-3 py-12">
        <Loader2 size={20} className="animate-spin text-fg-muted" aria-hidden="true" />
        <p role="status" className="text-sm text-fg-muted">
          Loading notes.
        </p>
      </Card>
    );
  }

  if (isError && notes.length === 0) {
    return (
      <LoadFailed
        message={errorText(error)}
        onRetry={() => void refetch()}
        isRetrying={isFetching}
      />
    );
  }

  if (notes.length === 0) {
    return (
      <Card>
        <p className="text-sm text-fg-muted max-w-prose">
          No shared notes yet. Pin a message from this chat and share it with the group.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {notes.map((note) => (
        <NoteCard
          key={note.id}
          noteId={note.id}
          body={note.body}
          saidAt={note.saidAt}
          contributor={note.contributor}
          pinnedBy={note.pinnedBy}
          question={note.question}
        />
      ))}

      {(isError || isFetchNextPageError) && (
        <div
          role="alert"
          className="rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger flex flex-wrap items-center justify-between gap-3"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" aria-hidden="true" />
            <span>{errorText(error)}</span>
          </span>
          <Button
            type="button"
            variant="secondary"
            disabled={isFetching || isFetchingNextPage}
            onClick={() => void (isFetchNextPageError ? fetchNextPage() : refetch())}
          >
            Try again
          </Button>
        </div>
      )}

      {hasNextPage && !isFetchNextPageError && (
        <div className="pt-2">
          <Button
            type="button"
            variant="secondary"
            disabled={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
            className="w-full"
          >
            {isFetchingNextPage ? 'Loading...' : 'Load more'}
          </Button>
        </div>
      )}
    </div>
  );
};
