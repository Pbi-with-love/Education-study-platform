import { useEffect, useRef, useState } from 'react';
import type { Note } from '@nexus/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { myNotesInfiniteQueryOptions } from '../../../services/noteService';
import { uniqueById, useFocusRefetch } from '../../board';

export function useNoteChoice(initialIds: string[], attached?: Note[]) {
  const query = useInfiniteQuery(myNotesInfiniteQueryOptions);
  useFocusRefetch(query.refetch, query.isFetchingNextPage);
  const [ids, setIds] = useState(initialIds);
  const [missingCount, setMissingCount] = useState(0);
  const priorAttached = useRef(attached);
  const notes = uniqueById(query.data?.pages.flatMap((page) => page.notes) ?? []);
  const known = new Set([...notes, ...(attached ?? [])].map((note) => note.id));
  const missing = ids.filter((id) => !known.has(id));
  const missingKey = missing.join();

  useEffect(() => {
    if (!missingKey || !query.data || query.isFetching || query.isError) return;
    if (query.hasNextPage) {
      void query.fetchNextPage({ cancelRefetch: false });
      return;
    }
    const lost = missingKey.split(',');
    setIds((current) => current.filter((id) => !lost.includes(id)));
    setMissingCount((count) => count + lost.length);
  }, [missingKey, query.data, query.isFetching, query.isError, query.hasNextPage, query.fetchNextPage]);

  useEffect(() => {
    if (attached === priorAttached.current) return;
    const latestIds = new Set(attached?.map((note) => note.id));
    const removed = priorAttached.current?.filter((note) => !latestIds.has(note.id));
    priorAttached.current = attached;
    if (removed?.length) {
      setIds((current) => current.filter((id) => !removed.some((note) => note.id === id)));
    }
  }, [attached]);

  function toggle(id: string) {
    setIds((current) => current.includes(id)
      ? current.filter((chosen) => chosen !== id)
      : current.length < 10 ? [...current, id] : current);
  }

  function reset() {
    setIds([]);
    setMissingCount(0);
  }

  return { query, ids, notes, toggle, reset, missingCount, looking: missing.length > 0 };
}
