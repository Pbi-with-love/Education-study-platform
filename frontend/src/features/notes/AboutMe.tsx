import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import type { NotesAboutMeResponse } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { errorText } from '../../lib/errors';
import { LoadFailed } from '../progress';
import { NoteCard } from './NoteCard';
import { contributorName } from './rules';
import { useAboutMeNotes } from './state/useNotes';

type AboutMeItem = NotesAboutMeResponse['notes'][number];

const STATUS_LABELS: Record<AboutMeItem['publicStatus'], string> = {
  asked: 'Waiting for your answer',
  agreed: 'Public',
  declined: 'Declined',
};

interface AboutMeProps {
  myUserId: string;
  myDisplayName: string;
}

export const AboutMe: React.FC<AboutMeProps> = ({ myUserId, myDisplayName }) => {
  const { query, respondConsent } = useAboutMeNotes();
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [noteErrors, setNoteErrors] = useState<Record<string, string>>({});
  const [goneError, setGoneError] = useState<{ noteId: string; message: string } | null>(null);
  const [consentTarget, setConsentTarget] = useState<AboutMeItem | null>(null);
  const [dialogError, setDialogError] = useState('');

  const inFlightRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const agreeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const focusDeclinedRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // After No or Take back: focus the card's next button once it is on screen.
  useEffect(() => {
    const noteId = focusDeclinedRef.current;
    if (!noteId || busyIds.has(noteId)) return;
    if (query.data?.notes.find((n) => n.id === noteId)?.publicStatus !== 'declined') return;
    focusDeclinedRef.current = null;
    listRef.current?.querySelector<HTMLElement>(`[data-note-id="${noteId}"] button`)?.focus();
  }, [query.data, busyIds]);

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

  async function handleConsent(noteId: string, agree: boolean) {
    if (inFlightRef.current.has(noteId)) return;
    inFlightRef.current.add(noteId);
    setBusy(noteId, true);
    clearError(noteId);
    setDialogError('');
    try {
      const res = await respondConsent(noteId, agree);
      if (!mountedRef.current) return;
      if (res.ok) {
        if (agree) setConsentTarget(null);
        else focusDeclinedRef.current = noteId;
      } else if (res.code === 'NOTE_NOT_FOUND') {
        if (agree) setConsentTarget(null);
        setGoneError({ noteId, message: res.message });
      } else if (agree) {
        setDialogError(res.message);
      } else {
        setNoteErrors((prev) => ({ ...prev, [noteId]: res.message }));
      }
    } finally {
      inFlightRef.current.delete(noteId);
      if (mountedRef.current) setBusy(noteId, false);
    }
  }

  function openConsentDialog(item: AboutMeItem, trigger: HTMLButtonElement) {
    agreeTriggerRef.current = trigger;
    setDialogError('');
    setConsentTarget(item);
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

  const items = query.data?.notes ?? [];
  const hasLoadError = query.isError;

  if (hasLoadError && items.length === 0) {
    return (
      <LoadFailed
        message={errorText(query.error)}
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }

  const itemIdSet = new Set(items.map((item) => item.id));
  const showListGoneError = goneError && !itemIdSet.has(goneError.noteId);

  if (items.length === 0) {
    return (
      <div className="space-y-4">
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
            Nobody asked to make your words public.
          </p>
        </Card>
      </div>
    );
  }

  const isDialogBusy = consentTarget ? busyIds.has(consentTarget.id) : false;

  return (
    <div ref={listRef} tabIndex={-1} className="space-y-4 focus:outline-none">
      {hasLoadError && (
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
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Try again
          </Button>
        </div>
      )}

      {showListGoneError && (
        <div
          role="alert"
          className="rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger flex items-start gap-2"
        >
          <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
          <span>{goneError.message}</span>
        </div>
      )}

      {items.map((item) => {
        const isBusy = busyIds.has(item.id);
        let footer: React.ReactNode = null;
        if (item.publicStatus === 'asked') {
          footer = (
            <>
              <Button
                type="button"
                variant="soft"
                disabled={isBusy}
                onClick={(e) => openConsentDialog(item, e.currentTarget)}
              >
                Agree
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={isBusy}
                onClick={() => void handleConsent(item.id, false)}
              >
                No
              </Button>
            </>
          );
        } else if (item.publicStatus === 'agreed') {
          footer = (
            <Button
              type="button"
              variant="secondary"
              disabled={isBusy}
              onClick={() => void handleConsent(item.id, false)}
            >
              Take back
            </Button>
          );
        } else if (item.publicStatus === 'declined') {
          footer = (
            <Button
              type="button"
              variant="soft"
              disabled={isBusy}
              onClick={(e) => openConsentDialog(item, e.currentTarget)}
            >
              Agree after all
            </Button>
          );
        }

        return (
          <NoteCard
            key={item.id}
            noteId={item.id}
            body={item.body}
            saidAt={item.saidAt}
            contributor={{ userId: myUserId, displayName: myDisplayName, avatarUrl: null }}
            contextLine={`${contributorName(item.pinnedBy)} asks to make your words public.`}
            status={STATUS_LABELS[item.publicStatus]}
            error={goneError?.noteId === item.id ? goneError.message : noteErrors[item.id]}
            footer={footer}
          />
        );
      })}

      <Dialog
        open={Boolean(consentTarget)}
        onOpenChange={(next) => {
          if (!next && !isDialogBusy) {
            setConsentTarget(null);
            setDialogError('');
          }
        }}
      >
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (agreeTriggerRef.current?.isConnected) {
              agreeTriggerRef.current.focus();
            } else {
              listRef.current?.focus();
            }
          }}
        >
          <DialogTitle>Make your words public?</DialogTitle>
          {consentTarget && (
            <>
              <div className="bg-surface-2 rounded-xl p-3">
                <p className="text-sm text-fg whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                  {consentTarget.body}
                </p>
              </div>
              <p className="text-sm text-fg-muted max-w-prose">
                Everyone who is signed in to Nexus will be able to read these words with your name.
                Check that they name nobody else. You can take this back at any time.
              </p>
              {dialogError && (
                <div
                  role="alert"
                  className="rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger flex items-start gap-2"
                >
                  <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
                  <span>{dialogError}</span>
                </div>
              )}
              <div className="grid grid-cols-2 sm:flex sm:justify-end gap-3 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isDialogBusy}
                  onClick={() => {
                    setConsentTarget(null);
                    setDialogError('');
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="default"
                  disabled={isDialogBusy}
                  onClick={() => void handleConsent(consentTarget.id, true)}
                >
                  {isDialogBusy ? 'Saving...' : 'Agree'}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
