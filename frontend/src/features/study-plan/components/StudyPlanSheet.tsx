import React, { useEffect, useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '../../../components/ui/sheet';
import { errorText } from '../../../lib/errors';
import { MAX_PLAN_ITEMS, type StudyPlan, validatePlanItemText } from '../state/planDraft';
import { StudyPlanItemRow } from './StudyPlanItemRow';

export interface StudyPlanSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
  draft: StudyPlan;
  isDirty: boolean;
  isLoading: boolean;
  isLoadError: boolean;
  loadError: unknown;
  isSaving: boolean;
  isReloading: boolean;
  conflict: boolean;
  saveError: unknown | null;
  savedNotice: boolean;
  editingId: string | null;
  onEditingIdChange: (id: string | null) => void;
  onRetryLoad: () => void;
  onReloadLatest: () => Promise<boolean>;
  onSave: () => void;
  onCancel: () => void;
  onAddItem: (text: string) => void;
  onApplyEdit: (id: string, text: string) => void;
  onToggleDone: (id: string) => void;
  onToggleCurrent: (id: string) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onRemove: (id: string) => void;
}

const PLAN_ERROR_OVERRIDES = {
  INVALID_STATE: 'Your study plan changed elsewhere and could not be saved.',
  INVALID_INPUT: 'Please check your study plan tasks and try again.',
};

function isTriggerFocusable(
  el: HTMLButtonElement | null | undefined,
): el is HTMLButtonElement {
  if (!el || !el.isConnected || el.disabled) return false;
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    if (
      node.hidden ||
      node.hasAttribute('inert') ||
      node.getAttribute('aria-hidden') === 'true'
    ) {
      return false;
    }
    const style = window.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false;
    }
  }
  if (
    typeof el.checkVisibility === 'function' &&
    !el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true })
  ) {
    return false;
  }
  return true;
}

/** Right-side sheet editor for the user's private study plan. */
export const StudyPlanSheet: React.FC<StudyPlanSheetProps> = ({
  open,
  onOpenChange,
  triggerRef,
  draft,
  isDirty,
  isLoading,
  isLoadError,
  loadError,
  isSaving,
  isReloading,
  conflict,
  saveError,
  savedNotice,
  editingId,
  onEditingIdChange,
  onRetryLoad,
  onReloadLatest,
  onSave,
  onCancel,
  onAddItem,
  onApplyEdit,
  onToggleDone,
  onToggleCurrent,
  onMove,
  onRemove,
}) => {
  const [newTaskText, setNewTaskText] = useState('');
  const [newTaskError, setNewTaskError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setNewTaskText('');
      setNewTaskError(null);
    }
  }, [open]);

  const isAtMaxItems = draft.items.length >= MAX_PLAN_ITEMS;
  const isBusy = isSaving || isReloading;
  const newTaskErrorId = 'study-plan-new-task-error';
  const maxItemsId = 'study-plan-max-items';

  const handleReloadLatest = async () => {
    const reloaded = await onReloadLatest();
    if (reloaded) {
      setNewTaskText('');
      setNewTaskError(null);
    }
  };

  const handleAddSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isAtMaxItems || isBusy) return;

    const result = validatePlanItemText(newTaskText);
    if (!result.ok) {
      setNewTaskError(result.error);
      return;
    }

    setNewTaskError(null);
    setNewTaskText('');
    onAddItem(result.text);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-lg flex flex-col"
        onEscapeKeyDown={(event) => {
          if (isBusy) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (isBusy) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (isBusy) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const trigger = triggerRef?.current;
          if (isTriggerFocusable(trigger)) {
            trigger.focus();
          }
        }}
      >
        <SheetHeader className="pr-12">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SheetTitle className="flex items-center gap-2">
              <Lock size={20} className="text-accent shrink-0" aria-hidden="true" />
              My study plan
            </SheetTitle>
            <Badge variant="neutral" className="tabular-nums">
              {draft.items.length} / {MAX_PLAN_ITEMS}
            </Badge>
          </div>
          <SheetDescription>
            Private to your account. Separate from shared room goals.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto space-y-4 min-h-0 scroll-pb-4">
          {isLoading ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl bg-surface-2 p-4 text-sm text-fg-muted"
            >
              <Loader2 size={16} className="animate-spin shrink-0" aria-hidden="true" />
              <span>Loading your study plan...</span>
            </div>
          ) : isLoadError ? (
            <div
              role="alert"
              className="rounded-xl bg-danger-tint text-danger p-4 space-y-3 text-sm"
            >
              <p>{errorText(loadError, PLAN_ERROR_OVERRIDES)}</p>
              <Button type="button" variant="secondary" onClick={onRetryLoad}>
                Try again
              </Button>
            </div>
          ) : (
            <>
              {conflict && (
                <div
                  role="alert"
                  className="bg-warning-tint text-warning rounded-xl p-4 space-y-2 text-sm"
                >
                  <p className="font-bold">
                    {errorText(saveError, PLAN_ERROR_OVERRIDES)}
                  </p>
                  <p>
                    Reloading the latest version will discard your unsaved changes.
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void handleReloadLatest()}
                    disabled={isBusy}
                  >
                    {isReloading ? 'Reloading...' : 'Reload latest plan'}
                  </Button>
                </div>
              )}

              {!conflict && saveError !== null && (
                <div
                  role="alert"
                  className="bg-danger-tint text-danger rounded-xl p-4 text-sm"
                >
                  {errorText(saveError, PLAN_ERROR_OVERRIDES)}
                </div>
              )}

              {savedNotice && (
                <div
                  role="status"
                  className="bg-success-tint text-success rounded-xl px-4 py-2 text-sm"
                >
                  Plan saved.
                </div>
              )}

              <form onSubmit={handleAddSubmit} className="space-y-2">
                <Label htmlFor="study-plan-new-task">New task</Label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <Input
                    id="study-plan-new-task"
                    value={newTaskText}
                    disabled={isAtMaxItems || isBusy}
                    placeholder="What do you want to study next?"
                    onChange={(e) => {
                      setNewTaskText(e.target.value);
                      if (newTaskError) setNewTaskError(null);
                    }}
                    aria-invalid={Boolean(newTaskError)}
                    aria-describedby={
                      newTaskError
                        ? newTaskErrorId
                        : isAtMaxItems
                          ? maxItemsId
                          : undefined
                    }
                    className="flex-1 min-w-0"
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    disabled={isAtMaxItems || isBusy}
                  >
                    Add task
                  </Button>
                </div>
                {newTaskError && (
                  <p id={newTaskErrorId} className="text-xs text-danger">
                    {newTaskError}
                  </p>
                )}
                {isAtMaxItems && (
                  <p id={maxItemsId} className="text-xs text-warning">
                    You have reached the maximum of {MAX_PLAN_ITEMS} tasks.
                  </p>
                )}
              </form>

              {draft.items.length === 0 ? (
                <p className="rounded-xl bg-surface-2 p-4 text-sm text-fg-muted">
                  No tasks in your study plan yet. Add your first task above.
                </p>
              ) : (
                <ol aria-label="Study plan tasks" className="space-y-2">
                  {draft.items.map((item, index) => (
                    <StudyPlanItemRow
                      key={item.id}
                      item={item}
                      index={index}
                      totalCount={draft.items.length}
                      isCurrent={draft.currentId === item.id}
                      isEditing={editingId === item.id}
                      disabled={isBusy}
                      onStartEdit={(id) => onEditingIdChange(id)}
                      onCancelEdit={() => onEditingIdChange(null)}
                      onApplyEdit={onApplyEdit}
                      onToggleDone={onToggleDone}
                      onToggleCurrent={onToggleCurrent}
                      onMove={onMove}
                      onRemove={onRemove}
                    />
                  ))}
                </ol>
              )}
            </>
          )}
        </div>

        <SheetFooter className="border-t border-line pt-4 flex-row justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={onCancel}
            disabled={isBusy}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="default"
            onClick={onSave}
            disabled={isBusy || !isDirty || isLoading || isLoadError}
          >
            {isSaving ? 'Saving...' : 'Save plan'}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
};
