import React, { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import type { Goal, GoalInput } from '@nexus/contracts';
import { Button } from '../../../../components/ui/button';
import { Input } from '../../../../components/ui/input';
import { Label } from '../../../../components/ui/label';
import { toGoalPayload, type GoalFormItem } from '../../state/goals';
import type { CommandResult } from '../../state/RoomProvider';

interface GoalFormProps {
  initialGoals: Goal[];
  autoFocusFirst?: boolean;
  onSave: (goals: GoalInput[]) => Promise<CommandResult>;
  onCancel: () => void;
}

interface DraftGoalItem extends GoalFormItem {
  draftKey: string;
}

export const GoalForm: React.FC<GoalFormProps> = ({
  initialGoals,
  autoFocusFirst = false,
  onSave,
  onCancel,
}) => {
  const nextDraftKeyRef = useRef(0);
  const createDraftItem = (item: GoalFormItem): DraftGoalItem => {
    const draftKey = `goal-draft-${nextDraftKeyRef.current}`;
    nextDraftKeyRef.current += 1;
    return { ...item, draftKey };
  };

  const [items, setItems] = useState<DraftGoalItem[]>(() =>
    initialGoals.length > 0
      ? initialGoals.slice(0, 3).map((g) => createDraftItem({ id: g.id, text: g.text }))
      : [createDraftItem({ text: '' })],
  );
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const moveUpRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const moveDownRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pendingFocusIndexRef = useRef<number | null>(null);
  const pendingMoveFocusRef = useRef<{ index: number; direction: 'up' | 'down' } | null>(null);

  useEffect(() => {
    if (autoFocusFirst) {
      inputRefs.current[0]?.focus();
    }
  }, [autoFocusFirst]);

  useEffect(() => {
    const idx = pendingFocusIndexRef.current;
    if (idx !== null) {
      pendingFocusIndexRef.current = null;
      inputRefs.current[idx]?.focus();
    }
  }, [items.length]);

  useEffect(() => {
    const pending = pendingMoveFocusRef.current;
    if (!pending) return;
    pendingMoveFocusRef.current = null;
    const { index, direction } = pending;
    // Focus stays on the moved control unless it hit a boundary and became disabled.
    const target =
      direction === 'up'
        ? index > 0
          ? moveUpRefs.current[index]
          : moveDownRefs.current[index]
        : index < items.length - 1
          ? moveDownRefs.current[index]
          : moveUpRefs.current[index];
    target?.focus();
  }, [items]);

  function moveGoal(idx: number, direction: 'up' | 'down'): void {
    const nextIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (nextIdx < 0 || nextIdx >= items.length) return;
    pendingMoveFocusRef.current = { index: nextIdx, direction };
    setItems((prev) => {
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(nextIdx, 0, moved);
      return next;
    });
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (isSavingRef.current) return;

    const knownIds = new Set(initialGoals.map((g) => g.id));
    const payload = toGoalPayload(items, knownIds);
    if (payload.length === 0) {
      setError('Enter at least one goal.');
      return;
    }

    isSavingRef.current = true;
    setIsSaving(true);
    setError('');
    try {
      const res = await onSave(payload);
      if (!res.ok) {
        setError(res.message);
      }
    } catch {
      setError('Could not save goals. Try again.');
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 min-w-0">
      <p className="text-xs text-fg-muted">
        Saved goals are visible to everyone in this session.
      </p>

      <div className="space-y-2">
        {items.map((item, idx) => {
          const inputId = `room-goal-input-${idx + 1}`;
          return (
            <div key={item.draftKey} className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={inputId} className="text-xs font-bold text-fg-muted mb-0">
                  Goal {idx + 1}
                </Label>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    ref={(el) => {
                      moveUpRefs.current[idx] = el;
                    }}
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={isSaving || idx === 0}
                    title={`Move goal ${idx + 1} up`}
                    onClick={() => moveGoal(idx, 'up')}
                  >
                    <ArrowUp size={16} aria-hidden="true" />
                    <span className="sr-only">Move goal {idx + 1} up</span>
                  </Button>
                  <Button
                    ref={(el) => {
                      moveDownRefs.current[idx] = el;
                    }}
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={isSaving || idx === items.length - 1}
                    title={`Move goal ${idx + 1} down`}
                    onClick={() => moveGoal(idx, 'down')}
                  >
                    <ArrowDown size={16} aria-hidden="true" />
                    <span className="sr-only">Move goal {idx + 1} down</span>
                  </Button>
                </div>
              </div>
              <Input
                id={inputId}
                ref={(el) => {
                  inputRefs.current[idx] = el;
                }}
                value={item.text}
                maxLength={200}
                disabled={isSaving}
                onChange={(e) => {
                  const nextText = e.target.value;
                  setItems((prev) =>
                    prev.map((entry, i) => (i === idx ? { ...entry, text: nextText } : entry)),
                  );
                }}
                placeholder="What do you want to finish?"
              />
            </div>
          );
        })}
      </div>

      {items.length < 3 && (
        <Button
          type="button"
          variant="ghost"
          disabled={isSaving}
          onClick={() =>
            setItems((prev) => {
              if (prev.length >= 3) return prev;
              pendingFocusIndexRef.current = prev.length;
              return [...prev, createDraftItem({ text: '' })];
            })
          }
          className="w-full"
        >
          <Plus size={16} aria-hidden="true" />
          Add goal
        </Button>
      )}

      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <Button type="submit" variant="soft" disabled={isSaving}>
          {isSaving ? 'Saving goals...' : 'Save goals'}
        </Button>
        <Button type="button" variant="ghost" disabled={isSaving} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
};
