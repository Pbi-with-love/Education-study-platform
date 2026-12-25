import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import type {
  Note,
  NoteConsentResponse,
  NoteReportPayload,
  NoteResponse,
  NotesAboutMeResponse,
  NotesResponse,
  PinNotePayload,
  PublicNotesResponse,
  ReportResponse,
  UpdateNotePayload,
} from '@nexus/contracts';
import {
  getAccessToken,
  http,
  refreshSession,
  setAccessToken,
  type HttpError,
} from '../lib/http';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

export const MY_NOTES_QUERY_KEY = ['notes', 'mine'] as const;
export const ABOUT_ME_NOTES_QUERY_KEY = ['notes', 'about-me'] as const;
export const PUBLIC_NOTES_QUERY_KEY = ['notes', 'public'] as const;
export const groupNotesQueryKey = (groupId: string) => ['groups', groupId, 'notes'] as const;

export interface PinNoteResult {
  note: Note;
  alreadyPinned: boolean;
}

async function doPinFetch(payload: PinNotePayload, skipAuthRetry = false): Promise<PinNoteResult> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const token = getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}/api/notes`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(payload),
  });

  if (response.status === 401 && !skipAuthRetry) {
    try {
      await refreshSession();
    } catch (error) {
      setAccessToken(null);
      throw error;
    }
    return doPinFetch(payload, true);
  }

  const text = await response.text();
  const data = (text ? JSON.parse(text) : {}) as NoteResponse & {
    code?: string;
    message?: string;
  };

  if (!response.ok) {
    const err: HttpError = new Error(data.message || 'Request failed.');
    err.status = response.status;
    err.code = data.code;
    err.data = data;
    err.requestId = response.headers?.get('X-Request-Id') || undefined;
    throw err;
  }

  return {
    note: data.note,
    alreadyPinned: response.status === 200,
  };
}

export function pinNote(payload: PinNotePayload): Promise<PinNoteResult> {
  return doPinFetch(payload);
}

export function getMyNotes(before?: string, signal?: AbortSignal): Promise<NotesResponse> {
  const qs = before ? `?before=${encodeURIComponent(before)}` : '';
  return http<NotesResponse>(`/api/notes${qs}`, { signal });
}

export function getGroupNotes(
  groupId: string,
  before?: string,
  signal?: AbortSignal,
): Promise<NotesResponse> {
  const qs = before ? `?before=${encodeURIComponent(before)}` : '';
  return http<NotesResponse>(`/api/groups/${encodeURIComponent(groupId)}/notes${qs}`, { signal });
}

export function getPublicNotes(
  before?: string,
  signal?: AbortSignal,
): Promise<PublicNotesResponse> {
  const qs = before ? `?before=${encodeURIComponent(before)}` : '';
  return http<PublicNotesResponse>(`/api/notes/public${qs}`, { signal });
}

export function getNotesAboutMe(signal?: AbortSignal): Promise<NotesAboutMeResponse> {
  return http<NotesAboutMeResponse>('/api/notes/about-me', { signal });
}

export function updateNote(noteId: string, payload: UpdateNotePayload): Promise<NoteResponse> {
  return http<NoteResponse>(`/api/notes/${encodeURIComponent(noteId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function setNoteConsent(noteId: string, agree: boolean, postVersion?: number): Promise<NoteConsentResponse> {
  return http<NoteConsentResponse>(`/api/notes/${encodeURIComponent(noteId)}/consent`, {
    method: 'PUT',
    body: JSON.stringify({ agree, postVersion }),
  });
}

export function deleteNote(noteId: string): Promise<{ ok: true }> {
  return http<{ ok: true }>(`/api/notes/${encodeURIComponent(noteId)}`, {
    method: 'DELETE',
  });
}

export function reportNote(payload: NoteReportPayload): Promise<ReportResponse> {
  return http<ReportResponse>('/api/reports', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export const myNotesInfiniteQueryOptions = infiniteQueryOptions({
  queryKey: MY_NOTES_QUERY_KEY,
  queryFn: ({ pageParam, signal }) => getMyNotes(pageParam, signal),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (lastPage) =>
    lastPage.hasMore && lastPage.notes.length > 0
      ? lastPage.notes[lastPage.notes.length - 1]?.id
      : undefined,
  refetchOnMount: 'always',
});

export const aboutMeNotesQueryOptions = queryOptions({
  queryKey: ABOUT_ME_NOTES_QUERY_KEY,
  queryFn: ({ signal }) => getNotesAboutMe(signal),
  refetchOnMount: 'always',
});

export const publicNotesInfiniteQueryOptions = infiniteQueryOptions({
  queryKey: PUBLIC_NOTES_QUERY_KEY,
  queryFn: ({ pageParam, signal }) => getPublicNotes(pageParam, signal),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (lastPage) =>
    lastPage.hasMore && lastPage.notes.length > 0
      ? lastPage.notes[lastPage.notes.length - 1]?.id
      : undefined,
  refetchOnMount: 'always',
});

export const groupNotesInfiniteQueryOptions = (groupId: string) =>
  infiniteQueryOptions({
    queryKey: groupNotesQueryKey(groupId),
    queryFn: ({ pageParam, signal }) => getGroupNotes(groupId, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore && lastPage.notes.length > 0
        ? lastPage.notes[lastPage.notes.length - 1]?.id
        : undefined,
    refetchOnMount: 'always',
    gcTime: 0,
  });

export function invalidateNoteLists(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: ['notes'] });
  void queryClient.invalidateQueries({ queryKey: ['posts'] });
  void queryClient.invalidateQueries({
    predicate: (q) => q.queryKey[0] === 'groups' && q.queryKey[2] === 'notes',
  });
}
