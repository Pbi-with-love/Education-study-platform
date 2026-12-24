import React, { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Plus } from 'lucide-react';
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

export const GoalForm: React.FC<GoalFormProps> = ({
  initialGoals,
  autoFocusFirst = false,
  onSave,
  onCancel,
}) => {
  const [items, setItems] = useState<GoalFormItem[]>(() =>
    initialGoals.length > 0
      ? initialGoals.slice(0, 3).map((g) => ({ id: g.id, text: g.text }))
      : [{ text: '' }],
  );
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const pendingFocusIndexRef = useRef<number | null>(null);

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

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const knownIds = new Set(initialGoals.map((g) => g.id));
    const payload = toGoalPayload(items, knownIds);
    if (payload.length === 0) {
      setError('Enter at least one goal.');
      return;
    }

    setIsSaving(true);
    setError('');
    try {
      const res = await onSave(payload);
      if (!res.ok) {
        setError(res.message);
      }
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 min-w-0">
      <div className="space-y-2">
        {items.map((item, idx) => {
          const inputId = `room-goal-input-${idx + 1}`;
          return (
            <div key={item.id ?? `new-${idx}`} className="space-y-1">
              <Label htmlFor={inputId} className="text-xs font-bold text-fg-muted mb-1">
                Goal {idx + 1}
              </Label>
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
              return [...prev, { text: '' }];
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
          Save goals
        </Button>
        <Button type="button" variant="ghost" disabled={isSaving} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
};
