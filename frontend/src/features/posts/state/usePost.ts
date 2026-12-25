import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreatePostPayload, PostResponse } from '@nexus/contracts';
import {
  createPost, getPost, postQueryKey, POSTS_QUERY_KEY, setPostHelpful,
} from '../../../services/postService';
import { MY_NOTES_QUERY_KEY, invalidateNoteLists } from '../../../services/noteService';
import { isValidUuid, useFocusRefetch } from '../../board';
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

  return { query, gone, takeBackQuote, markHelpful, post: gone ? undefined : query.data?.post };
}

export function usePublishPost() {
  const client = useQueryClient();

  return async (payload: CreatePostPayload) => {
    try {
      const response = await createPost(payload);
      await client.cancelQueries({ queryKey: POSTS_QUERY_KEY });
      client.setQueryData(postQueryKey(response.post.id), response);
      invalidateNoteLists(client);
      return response.post;
    } catch (error) {
      void client.invalidateQueries({ queryKey: POSTS_QUERY_KEY });
      void client.invalidateQueries({ queryKey: MY_NOTES_QUERY_KEY });
      throw error;
    }
  };
}
