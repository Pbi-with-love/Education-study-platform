import { useQueryClient } from '@tanstack/react-query';
import type { NoteReportPayload } from '@nexus/contracts';
import type { HttpError } from '../../../lib/http';
import { invalidateNoteLists, reportNote, setNoteConsent } from '../../../services/noteService';
import { noteErrorText } from '../rules';

/** Take back and report, without loading the list of public notes. */
export function usePublicNoteActions(onChanged: () => Promise<void> | void) {
  const queryClient = useQueryClient();

  /** Returns the reason it did not work, or ''. */
  async function takeBack(noteId: string): Promise<string> {
    try {
      await setNoteConsent(noteId, false);
    } catch (error) {
      if ((error as HttpError).code === 'NOTE_NOT_FOUND') await onChanged();
      return noteErrorText(error);
    }
    invalidateNoteLists(queryClient);
    await onChanged();
    return '';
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
