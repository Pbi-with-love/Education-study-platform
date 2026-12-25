import { useEffect, useRef, useState } from 'react';
import type { Note } from '@nexus/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { myNotesInfiniteQueryOptions } from '../../../services/noteService';
import { uniqueById, useFocusRefetch } from '../../board';

export function useNoteChoice(initialIds: string[], attached?: Note[]) {
  const query = useInfiniteQuery(myNotesInfiniteQueryOptions);
  useFocusRefetch(query.refetch, query.isFetchingNextPage);
  const [ids, setIds] = useState(initialIds);
  const [pending, setPending] = useState(attached ? [] : initialIds);
  const [missingCount, setMissingCount] = useState(0);
  const priorAttached = useRef(attached);
  const notes = uniqueById(query.data?.pages.flatMap((page) => page.notes) ?? []);

  useEffect(() => {
    if (!pending.length || !query.data || query.isFetching || query.isError) return;
    const loaded = new Set(query.data.pages.flatMap((page) => page.notes.map((note) => note.id)));
    const missing = pending.filter((id) => !loaded.has(id));
    if (missing.length && query.hasNextPage) {
      if (missing.length !== pending.length) setPending(missing);
      void query.fetchNextPage({ cancelRefetch: false });
      return;
    }
    setPending([]);
    if (missing.length) {
      setIds((current) => current.filter((id) => !missing.includes(id)));
      setMissingCount(missing.length);
    }
  }, [pending, query.data, query.isFetching, query.isError, query.hasNextPage, query.fetchNextPage]);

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
    setPending([]);
    setIds([]);
    setMissingCount(0);
  }

  return { query, ids, notes, toggle, reset, missingCount, looking: pending.length > 0 };
}
