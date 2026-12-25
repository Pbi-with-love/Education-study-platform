import { useRef, useState, type ReactNode } from 'react';
import type { PublicNote } from '@nexus/contracts';
import { ActionsMenu, ReportDialog } from '../chat';
import { NoteCard } from './NoteCard';
import { contributorName, publicNoteAction, PUBLIC_NOTE_PRIVACY_TEXT } from './rules';
import { usePublicNoteActions, type TakeBackResult } from './state/usePublicNoteActions';

/** One public note with its menu, for places that are not the Public tab. */
export function PublicNoteCard({
  note,
  myUserId,
  header,
  showPinner = true,
  onChanged,
}: {
  note: PublicNote;
  myUserId: string;
  header?: ReactNode;
  showPinner?: boolean;
  /** After any answer to a take back, a failed one too. */
  onChanged: (took: TakeBackResult) => Promise<void> | void;
}) {
  const { takeBack, submitReport } = usePublicNoteActions(onChanged);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reporting, setReporting] = useState(false);
  const inFlightRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const action = publicNoteAction(note, myUserId);

  async function handleTakeBack() {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setError('');
    setError(await takeBack(note.id));
    inFlightRef.current = false;
    setBusy(false);
  }

  return (
    <>
      <NoteCard
        noteId={note.id}
        header={header}
        body={note.body}
        saidAt={note.saidAt}
        contributor={note.contributor}
        pinnedBy={showPinner ? note.pinnedBy : null}
        error={error}
        menu={
          <ActionsMenu
            label={`Actions for note from ${contributorName(note.contributor)}`}
            disabled={busy}
            items={[
              {
                ...action,
                onSelect: (trigger) => {
                  if (action.id === 'take_back') return void handleTakeBack();
                  triggerRef.current = trigger;
                  setReporting(true);
                },
              },
            ]}
          />
        }
      />
      {reporting && (
        <ReportDialog
          open
          noteId={note.id}
          privacyText={PUBLIC_NOTE_PRIVACY_TEXT}
          target={{
            targetType: 'message',
            targetId: note.id,
            previewText: note.body,
            title: 'Report this note',
          }}
          onSubmitNote={submitReport}
          onClose={() => setReporting(false)}
          onAfterCloseFocus={() => triggerRef.current?.focus()}
        />
      )}
    </>
  );
}
