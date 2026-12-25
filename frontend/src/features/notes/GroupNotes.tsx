import React from 'react';
import { Loader2 } from 'lucide-react';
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

      {hasNextPage && (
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
