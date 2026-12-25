import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AlertCircle, Loader2 } from 'lucide-react';
import type { Note } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { ConfirmDialog, type ConfirmResult } from '../../components/ui/confirm-dialog';
import { errorText } from '../../lib/errors';
import { uniqueById } from '../board';
import { LoadFailed } from '../progress';
import { NoteCard } from './NoteCard';
import { NoteMenu } from './NoteMenu';
import { makePublicPrompt, quoteStateText, statusText, type NoteActionId } from './rules';
import { useMyNotes } from './state/useNotes';

interface MyNotesProps {
  myUserId: string;
}

type ConfirmState =
  | { kind: 'make_public'; note: Note }
  | { kind: 'delete'; note: Note }
  | null;

export const MyNotes: React.FC<MyNotesProps> = ({ myUserId }) => {
  const navigate = useNavigate();
  const { query, patchNote, removeNote } = useMyNotes();
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [noteErrors, setNoteErrors] = useState<Record<string, string>>({});
  const [goneError, setGoneError] = useState<{ noteId: string; message: string } | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);

  const inFlightRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const confirmTriggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

  async function runDirectPatch(noteId: string, payload: { share: 'private' | 'group' } | { public: false }) {
    if (inFlightRef.current.has(noteId)) return;
    inFlightRef.current.add(noteId);
    setBusy(noteId, true);
    clearError(noteId);
    try {
      const res = await patchNote(noteId, payload);
      if (!mountedRef.current) return;
      if (!res.ok) {
        if (res.code === 'NOTE_NOT_FOUND') {
          setGoneError({ noteId, message: res.message });
        } else {
          setNoteErrors((prev) => ({ ...prev, [noteId]: res.message }));
        }
      }
    } finally {
      inFlightRef.current.delete(noteId);
      if (mountedRef.current) setBusy(noteId, false);
    }
  }

  function handleAction(note: Note, action: NoteActionId, trigger: HTMLButtonElement | null) {
    if (inFlightRef.current.has(note.id)) return;
    if (action === 'write_post') {
      void navigate(`/posts/new?note=${encodeURIComponent(note.id)}`);
      return;
    }
    if (action === 'share_group') {
      void runDirectPatch(note.id, { share: 'group' });
      return;
    }
    if (action === 'share_private') {
      void runDirectPatch(note.id, { share: 'private' });
      return;
    }
    if (action === 'stop_public') {
      void runDirectPatch(note.id, { public: false });
      return;
    }
    confirmTriggerRef.current = trigger;
    setConfirmState({ kind: action, note });
  }

  async function handleConfirmMakePublic(): Promise<ConfirmResult> {
    if (!confirmState || confirmState.kind !== 'make_public') return { ok: true };
    const noteId = confirmState.note.id;
    if (inFlightRef.current.has(noteId)) return { ok: true };
    inFlightRef.current.add(noteId);
    setBusy(noteId, true);
    clearError(noteId);
    try {
      const res = await patchNote(noteId, { public: true });
      if (!mountedRef.current) return { ok: true };
      if (res.ok) return { ok: true };
      if (
        res.code === 'RATE_LIMITED' ||
        res.code === 'INVALID_STATE' ||
        res.code === 'NOTE_NOT_FOUND'
      ) {
        if (res.code === 'NOTE_NOT_FOUND') {
          setGoneError({ noteId, message: res.message });
        } else {
          setNoteErrors((prev) => ({ ...prev, [noteId]: res.message }));
        }
        return { ok: true };
      }
      return { ok: false, message: res.message };
    } finally {
      inFlightRef.current.delete(noteId);
      if (mountedRef.current) setBusy(noteId, false);
    }
  }

  async function handleConfirmDelete(): Promise<ConfirmResult> {
    if (!confirmState || confirmState.kind !== 'delete') return { ok: true };
    const noteId = confirmState.note.id;
    if (inFlightRef.current.has(noteId)) return { ok: true };
    inFlightRef.current.add(noteId);
    setBusy(noteId, true);
    clearError(noteId);
    try {
      const res = await removeNote(noteId);
      if (!mountedRef.current) return { ok: true };
      if (res.ok) return { ok: true };
      if (res.code === 'NOTE_NOT_FOUND') {
        setGoneError({ noteId, message: res.message });
        return { ok: true };
      }
      return { ok: false, message: res.message };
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

  const notes = uniqueById(query.data?.pages.flatMap((page) => page.notes) ?? []);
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

  const boardLinkRow = (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-fg-muted">
      <p className="max-w-prose">
        A question found no answer? After the session, the person who asked can put it on the board.
      </p>
      <Link
        to="/board/mine"
        className="inline-flex min-h-11 items-center rounded-xl px-2 font-bold text-primary hover:bg-primary-tint active:bg-primary-tint-active shrink-0"
      >
        My questions
      </Link>
    </div>
  );

  if (notes.length === 0) {
    return (
      <div className="space-y-4">
        {boardLinkRow}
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
          <p className="text-sm text-fg-muted max-w-prose">
            No notes yet. Pin a message in a room or a group chat when something clicks.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div ref={listRef} tabIndex={-1} className="space-y-4">
      {boardLinkRow}
      {showListGoneError && (
        <div
          role="alert"
          className="rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger flex items-start gap-2"
        >
          <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
          <span>{goneError.message}</span>
        </div>
      )}

      {notes.map((note) => (
        <NoteCard
          key={note.id}
          noteId={note.id}
          body={note.body}
          saidAt={note.saidAt}
          contributor={note.contributor}
          question={note.question}
          group={note.group}
          contextLine={note.post && (
            <>In your post "<Link to={`/posts/${note.post.id}`}
              className="inline-flex min-h-11 items-center font-bold text-fg hover:text-primary hover:underline active:text-fg-muted">{note.post.title}</Link>"</>
          )}
          status={note.post ? quoteStateText(note) : statusText(note)}
          error={goneError?.noteId === note.id ? goneError.message : noteErrors[note.id]}
          menu={
            <NoteMenu
              note={note}
              myUserId={myUserId}
              disabled={busyIds.has(note.id)}
              onAction={(action, trigger) => handleAction(note, action, trigger)}
            />
          }
        />
      ))}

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

      <ConfirmDialog
        open={confirmState?.kind === 'make_public'}
        title="Make public"
        text={
          confirmState?.kind === 'make_public'
            ? makePublicPrompt(confirmState.note, myUserId)
            : ''
        }
        confirmLabel="Make public"
        busyLabel="Saving..."
        destructive={false}
        onConfirm={handleConfirmMakePublic}
        onClose={() => setConfirmState(null)}
        onAfterCloseFocus={() => {
          if (confirmTriggerRef.current?.isConnected) confirmTriggerRef.current.focus();
          else listRef.current?.focus();
        }}
      />

      <ConfirmDialog
        open={confirmState?.kind === 'delete'}
        title="Delete this note?"
        confirmLabel="Delete"
        busyLabel="Deleting..."
        destructive
        onConfirm={handleConfirmDelete}
        onClose={() => setConfirmState(null)}
        onAfterCloseFocus={() => {
          if (confirmTriggerRef.current?.isConnected) confirmTriggerRef.current.focus();
          else listRef.current?.focus();
        }}
      />
    </div>
  );
};
