import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuthUser } from '@nexus/contracts';
import { getAccessToken } from '../../../lib/http';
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

interface SaveSubmission {
  plan: StudyPlan;
  ownerUserId: string;
  sessionEpoch: number;
  submittedToken: string | null;
}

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
export function useStudyPlan(
  currentUser: AuthUser | null,
  visibility?: { open: boolean; onOpenChange: (open: boolean) => void },
) {
  const userId = currentUser?.id ?? null;
  const queryClient = useQueryClient();

  const [localOpen, setLocalOpen] = useState(false);
  const isOpen = visibility?.open ?? localOpen;
  const setIsOpen = visibility?.onOpenChange ?? setLocalOpen;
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
  const sessionEpochRef = useRef(0);
  const latestConfirmedVersionRef = useRef(-1);
  const loadSeqRef = useRef(0);
  const serverPlanRef = useRef<StudyPlan | null>(null);
  const conflictVersionRef = useRef<number | null>(null);
  const lastFreshFetchRef = useRef<{ seq: number; version: number } | null>(null);

  const planQuery = useQuery({
    queryKey: planQueryKey(userId),
    enabled: isOpen && Boolean(userId),
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async ({ signal }) => {
      const requestUserId = userId;
      const requestEpoch = sessionEpochRef.current;
      const requestSeq = ++loadSeqRef.current;
      const response = await getStudyPlan(signal);
      if (
        activeUserIdRef.current !== requestUserId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        throw new Error('Account changed while loading study plan.');
      }
      if (
        requestSeq < loadSeqRef.current ||
        response.plan.version < latestConfirmedVersionRef.current
      ) {
        if (serverPlanRef.current) {
          return {
            ok: true as const,
            plan: cloneStudyPlan(serverPlanRef.current),
          };
        }
        throw new Error('Stale study plan version.');
      }
      lastFreshFetchRef.current = {
        seq: requestSeq,
        version: response.plan.version,
      };
      latestConfirmedVersionRef.current = Math.max(
        latestConfirmedVersionRef.current,
        response.plan.version,
      );
      serverPlanRef.current = cloneStudyPlan(response.plan);
      return response;
    },
  });

  const isDirty = hydratedUserId === userId && isPlanDraftDirty(draft, serverPlan);

  useEffect(() => {
    if (!isOpen || !userId || activeUserIdRef.current !== userId) return;
    if (!planQuery.isSuccess || !planQuery.data) return;
    if (conflict) return;
    if (hasHydratedSession && isDirty) return;
    if (planQuery.data.plan.version < latestConfirmedVersionRef.current) return;

    const next = cloneStudyPlan(planQuery.data.plan);
    serverPlanRef.current = next;
    latestConfirmedVersionRef.current = Math.max(
      latestConfirmedVersionRef.current,
      next.version,
    );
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
    mutationFn: async (submission: SaveSubmission) => {
      if (
        activeUserIdRef.current !== submission.ownerUserId ||
        sessionEpochRef.current !== submission.sessionEpoch ||
        (submission.submittedToken !== null &&
          getAccessToken() !== submission.submittedToken)
      ) {
        throw new Error('Account changed before saving study plan.');
      }

      const response = await updateStudyPlan(submission.plan);

      if (
        activeUserIdRef.current !== submission.ownerUserId ||
        sessionEpochRef.current !== submission.sessionEpoch
      ) {
        throw new Error('Account changed while saving study plan.');
      }

      await queryClient.cancelQueries({
        queryKey: planQueryKey(submission.ownerUserId),
      });

      if (
        activeUserIdRef.current !== submission.ownerUserId ||
        sessionEpochRef.current !== submission.sessionEpoch
      ) {
        throw new Error('Account changed while saving study plan.');
      }

      if (response.plan.version < latestConfirmedVersionRef.current) {
        throw new Error('Stale study plan version.');
      }

      loadSeqRef.current += 1;
      latestConfirmedVersionRef.current = response.plan.version;
      serverPlanRef.current = cloneStudyPlan(response.plan);

      return { response, submission };
    },
    onSuccess: ({ response, submission }) => {
      if (
        activeUserIdRef.current !== submission.ownerUserId ||
        sessionEpochRef.current !== submission.sessionEpoch
      ) {
        return;
      }
      const next = cloneStudyPlan(response.plan);
      queryClient.setQueryData(planQueryKey(submission.ownerUserId), response);
      serverPlanRef.current = next;
      latestConfirmedVersionRef.current = next.version;
      conflictVersionRef.current = null;
      setServerPlan(next);
      setDraft(cloneStudyPlan(next));
      setHydratedUserId(submission.ownerUserId);
      setHasHydratedSession(true);
      setConflict(false);
      setSaveError(null);
      setSavedNotice(true);
      setEditingId(null);
    },
    onError: (error, submission) => {
      if (
        !activeUserIdRef.current ||
        activeUserIdRef.current !== submission.ownerUserId ||
        sessionEpochRef.current !== submission.sessionEpoch
      ) {
        return;
      }
      setSavedNotice(false);
      if (isConflictError(error)) {
        conflictVersionRef.current = submission.plan.version;
        setConflict(true);
        setSaveError(error);
        return;
      }
      conflictVersionRef.current = null;
      setConflict(false);
      setSaveError(error);
    },
  });

  const { reset: resetSaveMutation } = saveMutation;

  useEffect(() => {
    const previousUserId = activeUserIdRef.current;
    activeUserIdRef.current = userId;
    if (previousUserId !== userId) {
      sessionEpochRef.current += 1;
      latestConfirmedVersionRef.current = -1;
      loadSeqRef.current += 1;
      serverPlanRef.current = null;
      conflictVersionRef.current = null;
      lastFreshFetchRef.current = null;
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
      resetSaveMutation();
      void queryClient.cancelQueries({ queryKey: ['me', 'study-plan'] });
    }
  }, [queryClient, resetSaveMutation, setIsOpen, userId]);

  const isBusy = saveMutation.isPending || isReloading;

  const resetTransientToBaseline = useCallback(() => {
    conflictVersionRef.current = null;
    setConflict(false);
    setSaveError(null);
    setSavedNotice(false);
    setEditingId(null);
    setHasHydratedSession(false);
    setDraft(cloneStudyPlan(serverPlan ?? EMPTY_STUDY_PLAN));
  }, [serverPlan]);

  const openSheet = useCallback(() => {
    if (!userId) return;
    conflictVersionRef.current = null;
    setConflict(false);
    setSaveError(null);
    setSavedNotice(false);
    setEditingId(null);
    setHasHydratedSession(false);
    setIsOpen(true);
  }, [setIsOpen, userId]);

  const closeSheet = useCallback(() => {
    if (isBusy) return;
    setIsOpen(false);
    resetTransientToBaseline();
  }, [isBusy, resetTransientToBaseline, setIsOpen]);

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

  const reloadLatest = useCallback(async (): Promise<boolean> => {
    const requestUserId = activeUserIdRef.current;
    const requestEpoch = sessionEpochRef.current;
    if (!requestUserId || isReloading) return false;
    const beforeSeq = loadSeqRef.current;
    const rejectedVersion =
      conflictVersionRef.current ?? latestConfirmedVersionRef.current;
    setIsReloading(true);
    try {
      const result = await planQuery.refetch();
      if (
        activeUserIdRef.current !== requestUserId ||
        sessionEpochRef.current !== requestEpoch
      ) {
        return false;
      }
      if (
        result.status === 'success' &&
        !result.isError &&
        result.data &&
        lastFreshFetchRef.current !== null &&
        lastFreshFetchRef.current.seq > beforeSeq &&
        result.data.plan.version > rejectedVersion
      ) {
        const next = cloneStudyPlan(result.data.plan);
        serverPlanRef.current = next;
        latestConfirmedVersionRef.current = next.version;
        conflictVersionRef.current = null;
        setServerPlan(next);
        setDraft(cloneStudyPlan(next));
        setHydratedUserId(requestUserId);
        setHasHydratedSession(true);
        setConflict(false);
        setSaveError(null);
        setSavedNotice(false);
        setEditingId(null);
        return true;
      }
      return false;
    } finally {
      if (
        activeUserIdRef.current === requestUserId &&
        sessionEpochRef.current === requestEpoch
      ) {
        setIsReloading(false);
      }
    }
  }, [isReloading, planQuery]);

  const handleSave = useCallback(() => {
    if (!userId || isBusy) return;
    if (!isDirty) return;
    setSavedNotice(false);
    setSaveError(null);
    const submission: SaveSubmission = {
      plan: cloneStudyPlan(draft),
      ownerUserId: userId,
      sessionEpoch: sessionEpochRef.current,
      submittedToken: getAccessToken(),
    };
    saveMutation.mutate(submission);
  }, [draft, isBusy, isDirty, saveMutation, userId]);

  const addItem = useCallback(
    (text: string) => {
      if (isBusy) return;
      setSavedNotice(false);
      setSaveError(null);
      setDraft((prev) => addDraftItem(prev, text));
    },
    [isBusy],
  );

  const updateItemText = useCallback(
    (id: string, text: string) => {
      if (isBusy) return;
      setSavedNotice(false);
      setSaveError(null);
      setDraft((prev) => updateDraftItemText(prev, id, text));
      setEditingId(null);
    },
    [isBusy],
  );

  const toggleDone = useCallback(
    (id: string) => {
      if (isBusy) return;
      setSavedNotice(false);
      setSaveError(null);
      setDraft((prev) => toggleDraftItemDone(prev, id));
    },
    [isBusy],
  );

  const toggleCurrent = useCallback(
    (id: string) => {
      if (isBusy) return;
      setSavedNotice(false);
      setSaveError(null);
      setDraft((prev) => toggleDraftItemCurrent(prev, id));
    },
    [isBusy],
  );

  const moveItem = useCallback(
    (index: number, direction: -1 | 1) => {
      if (isBusy) return;
      setSavedNotice(false);
      setSaveError(null);
      setDraft((prev) => moveDraftItem(prev, index, direction));
    },
    [isBusy],
  );

  const removeItem = useCallback(
    (id: string) => {
      if (isBusy) return;
      setSavedNotice(false);
      setSaveError(null);
      setEditingId((prev) => (prev === id ? null : prev));
      setDraft((prev) => removeDraftItem(prev, id));
    },
    [isBusy],
  );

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
