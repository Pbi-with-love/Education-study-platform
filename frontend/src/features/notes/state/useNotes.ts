import { useCallback } from 'react';
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import type {
  NoteReportPayload,
  NotesAboutMeResponse,
  NotesResponse,
  PublicNotesResponse,
  UpdateNotePayload,
} from '@nexus/contracts';
import type { HttpError } from '../../../lib/http';
import {
  ABOUT_ME_NOTES_QUERY_KEY,
  MY_NOTES_QUERY_KEY,
  PUBLIC_NOTES_QUERY_KEY,
  aboutMeNotesQueryOptions,
  deleteNote,
  groupNotesInfiniteQueryOptions,
  invalidateNoteLists,
  myNotesInfiniteQueryOptions,
  publicNotesInfiniteQueryOptions,
  reportNote,
  setNoteConsent,
  updateNote,
} from '../../../services/noteService';
import { noteErrorText } from '../rules';

export type NoteMutationResult =
  | { ok: true }
  | { ok: false; code?: string; message: string };

function errorCode(error: unknown): string | undefined {
  const code = (error as HttpError | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

export function useMyNotes() {
  const queryClient = useQueryClient();
  const query = useInfiniteQuery(myNotesInfiniteQueryOptions);

  const patchNote = useCallback(
    async (noteId: string, payload: UpdateNotePayload): Promise<NoteMutationResult> => {
      try {
        const res = await updateNote(noteId, payload);
        await queryClient.cancelQueries({ queryKey: MY_NOTES_QUERY_KEY });
        queryClient.setQueryData<InfiniteData<NotesResponse>>(MY_NOTES_QUERY_KEY, (old) => {
          if (!old) return old;
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              notes: page.notes.map((n) => (n.id === noteId ? res.note : n)),
            })),
          };
        });
        invalidateNoteLists(queryClient);
        return { ok: true };
      } catch (error) {
        invalidateNoteLists(queryClient);
        return { ok: false, code: errorCode(error), message: noteErrorText(error) };
      }
    },
    [queryClient],
  );

  const removeNote = useCallback(
    async (noteId: string): Promise<NoteMutationResult> => {
      try {
        await deleteNote(noteId);
        await queryClient.cancelQueries({ queryKey: MY_NOTES_QUERY_KEY });
        queryClient.setQueryData<InfiniteData<NotesResponse>>(MY_NOTES_QUERY_KEY, (old) => {
          if (!old) return old;
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              notes: page.notes.filter((n) => n.id !== noteId),
            })),
          };
        });
        invalidateNoteLists(queryClient);
        return { ok: true };
      } catch (error) {
        invalidateNoteLists(queryClient);
        return { ok: false, code: errorCode(error), message: noteErrorText(error) };
      }
    },
    [queryClient],
  );

  return { query, patchNote, removeNote };
}

export function useAboutMeNotes() {
  const queryClient = useQueryClient();
  const query = useQuery(aboutMeNotesQueryOptions);

  const respondConsent = useCallback(
    async (noteId: string, agree: boolean, postVersion?: number): Promise<NoteMutationResult> => {
      try {
        const res = await setNoteConsent(noteId, agree, postVersion);
        await queryClient.cancelQueries({ queryKey: ['posts'] });
        await queryClient.cancelQueries({ queryKey: ABOUT_ME_NOTES_QUERY_KEY });
        queryClient.setQueryData<NotesAboutMeResponse>(ABOUT_ME_NOTES_QUERY_KEY, (old) => {
          if (!old) return old;
          return {
            ...old,
            notes: old.notes.map((n) =>
              n.id === noteId ? { ...n, publicStatus: res.publicStatus } : n,
            ),
          };
        });
        invalidateNoteLists(queryClient);
        return { ok: true };
      } catch (error) {
        invalidateNoteLists(queryClient);
        return { ok: false, code: errorCode(error), message: noteErrorText(error) };
      }
    },
    [queryClient],
  );

  return { query, respondConsent };
}

export function usePublicNotes() {
  const queryClient = useQueryClient();
  const query = useInfiniteQuery(publicNotesInfiniteQueryOptions);

  const takeBack = useCallback(
    async (noteId: string): Promise<NoteMutationResult> => {
      try {
        await setNoteConsent(noteId, false);
        await queryClient.cancelQueries({ queryKey: PUBLIC_NOTES_QUERY_KEY });
        queryClient.setQueryData<InfiniteData<PublicNotesResponse>>(
          PUBLIC_NOTES_QUERY_KEY,
          (old) => {
            if (!old) return old;
            return {
              ...old,
              pages: old.pages.map((page) => ({
                ...page,
                notes: page.notes.filter((n) => n.id !== noteId),
              })),
            };
          },
        );
        invalidateNoteLists(queryClient);
        return { ok: true };
      } catch (error) {
        invalidateNoteLists(queryClient);
        return { ok: false, code: errorCode(error), message: noteErrorText(error) };
      }
    },
    [queryClient],
  );

  const submitReport = useCallback(
    async (
      payload: NoteReportPayload,
    ): Promise<{ ok: true } | { ok: false; message: string }> => {
      try {
        await reportNote(payload);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: noteErrorText(error) };
      }
    },
    [],
  );

  return { query, takeBack, submitReport };
}

export function useGroupNotes(groupId: string) {
  const query = useInfiniteQuery(groupNotesInfiniteQueryOptions(groupId));

  return {
    notes: query.data?.pages.flatMap((page) => page.notes) ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    isFetchNextPageError: query.isFetchNextPageError,
    isFetching: query.isFetching,
    isFetchingNextPage: query.isFetchingNextPage,
    hasNextPage: Boolean(query.hasNextPage),
    error: query.error,
    refetch: query.refetch,
    fetchNextPage: query.fetchNextPage,
  };
}
