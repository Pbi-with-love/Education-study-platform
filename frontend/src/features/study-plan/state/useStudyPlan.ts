import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuthUser } from '@nexus/contracts';
import {
  getStudyPlan,
  updateStudyPlan,
  type StudyPlan,
} from '../../../services/studyPlanService';
import {
  EMPTY_STUDY_PLAN,
  addDraftItem,
  cloneStudyPlan,
  isPlanDraftDirty,
  moveDraftItem,
  removeDraftItem,
  toggleDraftItemCurrent,
  toggleDraftItemDone,
  updateDraftItemText,
} from './planDraft';

function planQueryKey(userId: string | null) {
  return ['me', 'study-plan', userId] as const;
}

function isConflictError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const record = error as Record<string, unknown>;
  const status = Object.hasOwn(record, 'status') ? record.status : undefined;
  const code = Object.hasOwn(record, 'code') ? record.code : undefined;
  return status === 409 || code === 'INVALID_STATE';
}

/** Manages on-demand loading, local draft editing, conflict recovery, and account isolation for the private study plan. */
export function useStudyPlan(currentUser: AuthUser | null) {
  const userId = currentUser?.id ?? null;
  const queryClient = useQueryClient();

  const [isOpen, setIsOpen] = useState(false);
  const [hydratedUserId, setHydratedUserId] = useState<string | null>(null);
  const [hasHydratedSession, setHasHydratedSession] = useState(false);
  const [serverPlan, setServerPlan] = useState<StudyPlan | null>(null);
  const [draft, setDraft] = useState<StudyPlan>(() => cloneStudyPlan(EMPTY_STUDY_PLAN));
  const [conflict, setConflict] = useState(false);
  const [saveError, setSaveError] = useState<unknown | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isReloading, setIsReloading] = useState(false);

  const activeUserIdRef = useRef<string | null>(userId);

  useEffect(() => {
    const previousUserId = activeUserIdRef.current;
    activeUserIdRef.current = userId;
    if (previousUserId !== userId) {
      setIsOpen(false);
      setHydratedUserId(null);
      setHasHydratedSession(false);
      setServerPlan(null);
      setDraft(cloneStudyPlan(EMPTY_STUDY_PLAN));
      setConflict(false);
      setSaveError(null);
      setSavedNotice(false);
      setEditingId(null);
      setIsReloading(false);
      void queryClient.cancelQueries({ queryKey: ['me', 'study-plan'] });
    }
  }, [queryClient, userId]);

  const planQuery = useQuery({
    queryKey: planQueryKey(userId),
    enabled: isOpen && Boolean(userId),
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async ({ signal }) => {
      const requestUserId = userId;
      const response = await getStudyPlan(signal);
      if (activeUserIdRef.current !== requestUserId) {
        throw new Error('Account changed while loading study plan.');
      }
      return response;
    },
  });

  const isDirty = hydratedUserId === userId && isPlanDraftDirty(draft, serverPlan);

  useEffect(() => {
    if (!isOpen || !userId || activeUserIdRef.current !== userId) return;
    if (!planQuery.isSuccess || !planQuery.data) return;
    if (conflict) return;
    if (hasHydratedSession && isDirty) return;

    const next = cloneStudyPlan(planQuery.data.plan);
    setServerPlan(next);
    setDraft(cloneStudyPlan(next));
    setHydratedUserId(userId);
    setHasHydratedSession(true);
  }, [
    conflict,
    hasHydratedSession,
    isDirty,
    isOpen,
    planQuery.data,
    planQuery.dataUpdatedAt,
    planQuery.isSuccess,
    userId,
  ]);

  const saveMutation = useMutation({
    mutationFn: async (planToSave: StudyPlan) => {
      const requestUserId = activeUserIdRef.current;
      const response = await updateStudyPlan(planToSave);
      if (activeUserIdRef.current !== requestUserId) {
        throw new Error('Account changed while saving study plan.');
      }
      return { response, requestUserId };
    },
    onSuccess: ({ response, requestUserId }) => {
      if (activeUserIdRef.current !== requestUserId) return;
      const next = cloneStudyPlan(response.plan);
      queryClient.setQueryData(planQueryKey(requestUserId), response);
      setServerPlan(next);
      setDraft(cloneStudyPlan(next));
      setHydratedUserId(requestUserId);
      setHasHydratedSession(true);
      setConflict(false);
      setSaveError(null);
      setSavedNotice(true);
      setEditingId(null);
    },
    onError: (error) => {
      if (!activeUserIdRef.current || activeUserIdRef.current !== userId) return;
      setSavedNotice(false);
      if (isConflictError(error)) {
        setConflict(true);
        setSaveError(error);
        return;
      }
      setConflict(false);
      setSaveError(error);
    },
  });

  const resetTransientToBaseline = useCallback(() => {
    setConflict(false);
    setSaveError(null);
    setSavedNotice(false);
    setEditingId(null);
    setHasHydratedSession(false);
    setDraft(cloneStudyPlan(serverPlan ?? EMPTY_STUDY_PLAN));
  }, [serverPlan]);

  const openSheet = useCallback(() => {
    if (!userId) return;
    setConflict(false);
    setSaveError(null);
    setSavedNotice(false);
    setEditingId(null);
    setHasHydratedSession(false);
    setIsOpen(true);
  }, [userId]);

  const closeSheet = useCallback(() => {
    if (saveMutation.isPending) return;
    setIsOpen(false);
    resetTransientToBaseline();
  }, [resetTransientToBaseline, saveMutation.isPending]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) {
        openSheet();
      } else {
        closeSheet();
      }
    },
    [closeSheet, openSheet],
  );

  const retryLoad = useCallback(() => {
    void planQuery.refetch();
  }, [planQuery]);

  const reloadLatest = useCallback(async () => {
    const requestUserId = activeUserIdRef.current;
    if (!requestUserId || isReloading) return;
    setIsReloading(true);
    try {
      const result = await planQuery.refetch();
      if (activeUserIdRef.current !== requestUserId) return;
      if (result.data) {
        const next = cloneStudyPlan(result.data.plan);
        setServerPlan(next);
        setDraft(cloneStudyPlan(next));
        setHydratedUserId(requestUserId);
        setHasHydratedSession(true);
        setConflict(false);
        setSaveError(null);
        setSavedNotice(false);
        setEditingId(null);
      } else if (result.error) {
        setSaveError(result.error);
      }
    } finally {
      if (activeUserIdRef.current === requestUserId) {
        setIsReloading(false);
      }
    }
  }, [isReloading, planQuery]);

  const handleSave = useCallback(() => {
    if (!userId || saveMutation.isPending || isReloading) return;
    if (!isDirty) return;
    setSavedNotice(false);
    setSaveError(null);
    saveMutation.mutate(draft);
  }, [draft, isDirty, isReloading, saveMutation, userId]);

  const addItem = useCallback((text: string) => {
    setSavedNotice(false);
    setSaveError(null);
    setDraft((prev) => addDraftItem(prev, text));
  }, []);

  const updateItemText = useCallback((id: string, text: string) => {
    setSavedNotice(false);
    setSaveError(null);
    setDraft((prev) => updateDraftItemText(prev, id, text));
    setEditingId(null);
  }, []);

  const toggleDone = useCallback((id: string) => {
    setSavedNotice(false);
    setSaveError(null);
    setDraft((prev) => toggleDraftItemDone(prev, id));
  }, []);

  const toggleCurrent = useCallback((id: string) => {
    setSavedNotice(false);
    setSaveError(null);
    setDraft((prev) => toggleDraftItemCurrent(prev, id));
  }, []);

  const moveItem = useCallback((index: number, direction: -1 | 1) => {
    setSavedNotice(false);
    setSaveError(null);
    setDraft((prev) => moveDraftItem(prev, index, direction));
  }, []);

  const removeItem = useCallback((id: string) => {
    setSavedNotice(false);
    setSaveError(null);
    setEditingId((prev) => (prev === id ? null : prev));
    setDraft((prev) => removeDraftItem(prev, id));
  }, []);

  const isLoading =
    isOpen &&
    Boolean(userId) &&
    !hasHydratedSession &&
    (planQuery.isPending || planQuery.isFetching);

  const isLoadError =
    isOpen &&
    Boolean(userId) &&
    !hasHydratedSession &&
    planQuery.isError &&
    !planQuery.isFetching;

  const visibleDraft = hydratedUserId === userId ? draft : EMPTY_STUDY_PLAN;

  return {
    isOpen: isOpen && Boolean(userId),
    draft: visibleDraft,
    isDirty,
    isLoading,
    isLoadError,
    loadError: planQuery.error,
    isSaving: saveMutation.isPending,
    isReloading,
    conflict,
    saveError,
    savedNotice,
    editingId,
    setEditingId,
    openSheet,
    closeSheet,
    handleOpenChange,
    retryLoad,
    reloadLatest,
    handleSave,
    addItem,
    updateItemText,
    toggleDone,
    toggleCurrent,
    moveItem,
    removeItem,
  };
}
