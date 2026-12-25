import { useQueryClient } from '@tanstack/react-query';
import type { NoteReportPayload } from '@nexus/contracts';
import type { HttpError } from '../../../lib/http';
import { invalidateNoteLists, reportNote, setNoteConsent } from '../../../services/noteService';
import { noteErrorText } from '../rules';

export interface TakeBackResult {
  ok: boolean;
  message: string;
  /** The note is not there any more: its card cannot keep the reason. */
  gone?: boolean;
}

/** Take back and report, without loading the list of public notes. */
export function usePublicNoteActions(onChanged: (took: TakeBackResult) => Promise<void> | void) {
  const queryClient = useQueryClient();

  /** Returns the reason it did not work, or ''. */
  async function takeBack(noteId: string): Promise<string> {
    let failure: HttpError | null = null;
    try {
      await setNoteConsent(noteId, false);
    } catch (error) {
      failure = error as HttpError;
    }
    // Also after a failure: the server may have saved it and lost only the answer.
    await onChanged({
      ok: !failure,
      gone: failure?.code === 'NOTE_NOT_FOUND',
      // What to say if the note leaves the screen.
      message: failure?.code === 'NOTE_NOT_FOUND' ? noteErrorText(failure) : 'You took your words back.',
    });
    invalidateNoteLists(queryClient);
    return failure ? noteErrorText(failure) : '';
  }

  async function submitReport(payload: NoteReportPayload) {
    try {
      await reportNote(payload);
      return { ok: true as const };
    } catch (error) {
      return { ok: false as const, message: noteErrorText(error) };
    }
  }

  return { takeBack, submitReport };
}
