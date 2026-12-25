import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import type { PublicNote } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { errorText } from '../../lib/errors';
import { ActionsMenu, ReportDialog, type ActionMenuItem } from '../chat';
import { LoadFailed } from '../progress';
import { NoteCard } from './NoteCard';
import { contributorName } from './rules';
import { usePublicNotes } from './state/useNotes';

const PUBLIC_NOTE_PRIVACY_TEXT =
  'The people who run the place where this was written and the admins of Nexus can read your report. They do not see who sent it, and nobody sees reports about themselves.';

interface PublicNotesProps {
  myUserId: string;
}

export const PublicNotes: React.FC<PublicNotesProps> = ({ myUserId }) => {
  const { query, takeBack, submitReport } = usePublicNotes();
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [noteErrors, setNoteErrors] = useState<Record<string, string>>({});
  const [goneError, setGoneError] = useState<{ noteId: string; message: string } | null>(null);
  const [reportTarget, setReportTarget] = useState<PublicNote | null>(null);

  const inFlightRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const reportTriggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const emptyRef = useRef<HTMLDivElement | null>(null);
  const takenBackRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // After Take back: once the note is gone, focus what is left.
  useEffect(() => {
    const noteId = takenBackRef.current;
    if (!noteId) return;
    if (query.data?.pages.some((page) => page.notes.some((n) => n.id === noteId))) return;
    takenBackRef.current = null;
    (listRef.current?.querySelector('button') ?? listRef.current ?? emptyRef.current)?.focus();
  }, [query.data]);

  function setBusy(noteId: string, busy: boolean) {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(noteId);
      else next.delete(noteId);
      return next;
    });
  }

  function clearError(noteId: string) {
    setGoneError(null);
    setNoteErrors((prev) => {
      if (!prev[noteId]) return prev;
      const next = { ...prev };
      delete next[noteId];
      return next;
    });
  }

  async function handleTakeBack(noteId: string) {
    if (inFlightRef.current.has(noteId)) return;
    inFlightRef.current.add(noteId);
    setBusy(noteId, true);
    clearError(noteId);
    try {
      const res = await takeBack(noteId);
      if (!mountedRef.current) return;
      if (res.ok) {
        takenBackRef.current = noteId;
      } else if (res.code === 'NOTE_NOT_FOUND') {
        setGoneError({ noteId, message: res.message });
      } else {
        setNoteErrors((prev) => ({ ...prev, [noteId]: res.message }));
      }
    } finally {
      inFlightRef.current.delete(noteId);
      if (mountedRef.current) setBusy(noteId, false);
    }
  }

  if (query.isPending) {
    return (
      <div
        role="status"
        className="flex items-center justify-center gap-2 py-12 text-sm text-fg-muted"
      >
        <Loader2 size={20} className="animate-spin" aria-hidden="true" />
        <span>Loading notes.</span>
      </div>
    );
  }

  const notes = query.data?.pages.flatMap((page) => page.notes) ?? [];
  const hasBackgroundError = query.isError || query.isFetchNextPageError;

  if (query.isError && notes.length === 0) {
    return (
      <LoadFailed
        message={errorText(query.error)}
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }

  const noteIdSet = new Set(notes.map((n) => n.id));
  const showListGoneError = goneError && !noteIdSet.has(goneError.noteId);

  if (notes.length === 0) {
    return (
      <div ref={emptyRef} tabIndex={-1} className="space-y-4 focus:outline-none">
        {showListGoneError && (
          <div
            role="alert"
            className="rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger flex items-start gap-2"
          >
            <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
            <span>{goneError.message}</span>
          </div>
        )}
        <Card>
          <p className="text-sm text-fg-muted max-w-prose">No public notes yet.</p>
        </Card>
      </div>
    );
  }

  return (
    <div ref={listRef} tabIndex={-1} className="space-y-4 focus:outline-none">
      {showListGoneError && (
        <div
          role="alert"
          className="rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger flex items-start gap-2"
        >
          <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
          <span>{goneError.message}</span>
        </div>
      )}

      {notes.map((note) => {
        const isOwn = note.contributor.userId === myUserId;
        const items: ActionMenuItem[] = isOwn
          ? [
              {
                id: 'take_back',
                label: 'Take back',
                onSelect: () => void handleTakeBack(note.id),
              },
            ]
          : [
              {
                id: 'report',
                label: 'Report',
                opensDialog: true,
                onSelect: (trigger) => {
                  reportTriggerRef.current = trigger;
                  setReportTarget(note);
                },
              },
            ];

        return (
          <NoteCard
            key={note.id}
            noteId={note.id}
            body={note.body}
            saidAt={note.saidAt}
            contributor={note.contributor}
            pinnedBy={note.pinnedBy}
            error={goneError?.noteId === note.id ? goneError.message : noteErrors[note.id]}
            menu={
              <ActionsMenu
                label={`Actions for note from ${contributorName(note.contributor)}`}
                items={items}
                disabled={busyIds.has(note.id)}
              />
            }
          />
        );
      })}

      {hasBackgroundError && (
        <div
          role="alert"
          className="rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger flex flex-wrap items-center justify-between gap-3"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" aria-hidden="true" />
            <span>{errorText(query.error)}</span>
          </span>
          <Button
            type="button"
            variant="secondary"
            disabled={query.isFetching || query.isFetchingNextPage}
            onClick={() =>
              void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())
            }
          >
            Try again
          </Button>
        </div>
      )}

      {query.hasNextPage && !query.isFetchNextPageError && (
        <div>
          <Button
            type="button"
            variant="secondary"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? 'Loading...' : 'Load more'}
          </Button>
        </div>
      )}

      <ReportDialog
        open={Boolean(reportTarget)}
        noteId={reportTarget?.id}
        privacyText={PUBLIC_NOTE_PRIVACY_TEXT}
        target={
          reportTarget
            ? {
                targetType: 'message',
                targetId: reportTarget.id,
                previewText: reportTarget.body,
                title: 'Report this note',
              }
            : null
        }
        onSubmitNote={submitReport}
        onClose={() => setReportTarget(null)}
        onAfterCloseFocus={() => {
          if (reportTriggerRef.current?.isConnected) reportTriggerRef.current.focus();
          else listRef.current?.focus();
        }}
      />
    </div>
  );
};
