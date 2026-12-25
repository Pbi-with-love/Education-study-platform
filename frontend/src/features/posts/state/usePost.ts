import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreatePostPayload, PostReportPayload, PostResponse, UpdatePostPayload } from '@nexus/contracts';
import {
  createPost, deletePost, getPost, postQueryKey, POSTS_QUERY_KEY, reportPost, setPostHelpful, updatePost,
} from '../../../services/postService';
import { MY_NOTES_QUERY_KEY, invalidateNoteLists } from '../../../services/noteService';
import { isValidUuid, useFocusRefetch } from '../../board';
import { errorText } from '../../../lib/errors';
import type { HttpError } from '../../../lib/http';

export function usePost(id: string) {
  const client = useQueryClient();
  const validId = isValidUuid(id);
  const query = useQuery({
    queryKey: postQueryKey(id),
    queryFn: ({ signal }) => getPost(id, signal),
    enabled: validId,
  });
  useFocusRefetch(query.refetch, false, validId);
  const gone = !validId || (query.error as HttpError | null)?.code === 'POST_NOT_FOUND';
  async function takeBackQuote(noteId: string, removed: boolean) {
    if (removed) {
      await client.cancelQueries({ queryKey: POSTS_QUERY_KEY });
      client.setQueryData<PostResponse>(postQueryKey(id), (current) => current && {
        ...current,
        post: { ...current.post, quotes: current.post.quotes.filter((note) => note.id !== noteId) },
      });
    }
    void client.invalidateQueries({ queryKey: POSTS_QUERY_KEY });
  }
  async function markHelpful(mark: boolean) {
    try {
      const result = await setPostHelpful(id, mark);
      await client.cancelQueries({ queryKey: POSTS_QUERY_KEY });
      client.setQueryData<PostResponse>(postQueryKey(id), (current) => current && {
        ...current,
        post: { ...current.post, isMarked: result.isMarked, helpfulCount: result.helpfulCount },
      });
      return result;
    } finally {
      void client.invalidateQueries({ queryKey: POSTS_QUERY_KEY });
    }
  }

  async function remove() {
    try {
      await deletePost(id);
      await client.cancelQueries({ queryKey: POSTS_QUERY_KEY });
      client.removeQueries({ queryKey: postQueryKey(id), exact: true });
      invalidateNoteLists(client);
      return { ok: true } as const;
    } catch (error) {
      void client.invalidateQueries({ queryKey: POSTS_QUERY_KEY });
      return { ok: false, message: errorText(error) } as const;
    }
  }

  async function report(payload: PostReportPayload) {
    try {
      await reportPost(payload);
      await client.cancelQueries({ queryKey: POSTS_QUERY_KEY });
      return { ok: true } as const;
    } catch (error) {
      return { ok: false, message: errorText(error) } as const;
    } finally {
      void client.invalidateQueries({ queryKey: POSTS_QUERY_KEY });
    }
  }

  return { query, gone, takeBackQuote, markHelpful, remove, report, post: gone ? undefined : query.data?.post };
}

export function useWritePost() {
  const client = useQueryClient();

  async function write(request: Promise<PostResponse>) {
    try {
      const response = await request;
      await client.cancelQueries({ queryKey: POSTS_QUERY_KEY });
      client.setQueryData(postQueryKey(response.post.id), response);
      invalidateNoteLists(client);
      return response.post;
    } catch (error) {
      void client.invalidateQueries({ queryKey: POSTS_QUERY_KEY });
      void client.invalidateQueries({ queryKey: MY_NOTES_QUERY_KEY });
      throw error;
    }
  }

  return {
    publish: (payload: CreatePostPayload) => write(createPost(payload)),
    edit: (id: string, payload: UpdatePostPayload) => write(updatePost(id, payload)),
  };
}
