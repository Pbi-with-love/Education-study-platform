import type { StudyPlan, StudyPlanItem } from '../../../services/studyPlanService';

export type { StudyPlan, StudyPlanItem };

export const MAX_PLAN_ITEMS = 30;
export const MAX_TASK_TEXT_LENGTH = 160;

export const EMPTY_STUDY_PLAN: StudyPlan = {
  version: 0,
  items: [],
  currentId: null,
};

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if ((code >= 0 && code <= 0x1f) || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/** Generates a lowercase RFC 4122 UUID v4 for new study plan items. */
export function generatePlanItemId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().toLowerCase();
  }

  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Returns a deep copy of a study plan so draft mutations stay isolated. */
export function cloneStudyPlan(plan: StudyPlan): StudyPlan {
  return {
    version: plan.version,
    items: plan.items.map((item) => ({
      id: item.id,
      text: item.text,
      done: item.done,
    })),
    currentId: plan.currentId,
  };
}

export type TextValidationResult =
  | { ok: true; text: string }
  | { ok: false; error: string };

/** Validates trimmed single-line task text (1-160 UTF-16 code units, no control chars). */
export function validatePlanItemText(raw: string): TextValidationResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Task text is required.' };
  }
  if (hasControlChar(trimmed)) {
    return {
      ok: false,
      error: 'Task text must be a single line with no control characters.',
    };
  }
  if (trimmed.length > MAX_TASK_TEXT_LENGTH) {
    return {
      ok: false,
      error: `Task text must be ${MAX_TASK_TEXT_LENGTH} characters or fewer.`,
    };
  }
  return { ok: true, text: trimmed };
}

/** Appends a new unfinished task with a fresh UUID v4 if under the item limit. */
export function addDraftItem(plan: StudyPlan, text: string): StudyPlan {
  if (plan.items.length >= MAX_PLAN_ITEMS) {
    return plan;
  }
  const nextItem: StudyPlanItem = {
    id: generatePlanItemId(),
    text,
    done: false,
  };
  return {
    ...plan,
    items: [...plan.items, nextItem],
  };
}

/** Updates a task's text while preserving its stable id and completion state. */
export function updateDraftItemText(plan: StudyPlan, id: string, text: string): StudyPlan {
  return {
    ...plan,
    items: plan.items.map((item) => (item.id === id ? { ...item, text } : item)),
  };
}

/** Toggles a task's done flag and clears currentId when completing the current task. */
export function toggleDraftItemDone(plan: StudyPlan, id: string): StudyPlan {
  let nextCurrentId = plan.currentId;
  const items = plan.items.map((item) => {
    if (item.id !== id) return item;
    const nextDone = !item.done;
    if (nextDone && nextCurrentId === id) {
      nextCurrentId = null;
    }
    return { ...item, done: nextDone };
  });

  return {
    ...plan,
    items,
    currentId: nextCurrentId,
  };
}

/** Toggles whether an unfinished task is marked as the current task. */
export function toggleDraftItemCurrent(plan: StudyPlan, id: string): StudyPlan {
  const target = plan.items.find((item) => item.id === id);
  if (!target || target.done) {
    return plan;
  }
  return {
    ...plan,
    currentId: plan.currentId === id ? null : id,
  };
}

/** Moves a task one step up (-1) or down (+1) in the ordered list. */
export function moveDraftItem(plan: StudyPlan, index: number, direction: -1 | 1): StudyPlan {
  const targetIndex = index + direction;
  if (index < 0 || index >= plan.items.length || targetIndex < 0 || targetIndex >= plan.items.length) {
    return plan;
  }
  const nextItems = [...plan.items];
  const [moved] = nextItems.splice(index, 1);
  nextItems.splice(targetIndex, 0, moved);
  return {
    ...plan,
    items: nextItems,
  };
}

/** Removes a task and clears currentId if the removed task was current. */
export function removeDraftItem(plan: StudyPlan, id: string): StudyPlan {
  return {
    ...plan,
    items: plan.items.filter((item) => item.id !== id),
    currentId: plan.currentId === id ? null : plan.currentId,
  };
}

/** Returns true when draft items or currentId differ from the persisted baseline plan. */
export function isPlanDraftDirty(draft: StudyPlan, base: StudyPlan | null): boolean {
  if (!base) return false;
  if (draft.currentId !== base.currentId) return true;
  if (draft.items.length !== base.items.length) return true;
  for (let i = 0; i < draft.items.length; i += 1) {
    const a = draft.items[i];
    const b = base.items[i];
    if (a.id !== b.id || a.text !== b.text || a.done !== b.done) {
      return true;
    }
  }
  return false;
}
