import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { type StudyPlanItem, validatePlanItemText } from '../state/planDraft';

export interface StudyPlanItemRowProps {
  item: StudyPlanItem;
  index: number;
  totalCount: number;
  isCurrent: boolean;
  isEditing: boolean;
  disabled?: boolean;
  onStartEdit: (id: string) => void;
  onCancelEdit: () => void;
  onApplyEdit: (id: string, text: string) => void;
  onToggleDone: (id: string) => void;
  onToggleCurrent: (id: string) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onRemove: (id: string) => void;
}

/** Renders a single study plan task row with inline edit, reorder, completion, and current selection controls. */
export const StudyPlanItemRow: React.FC<StudyPlanItemRowProps> = ({
  item,
  index,
  totalCount,
  isCurrent,
  isEditing,
  disabled = false,
  onStartEdit,
  onCancelEdit,
  onApplyEdit,
  onToggleDone,
  onToggleCurrent,
  onMove,
  onRemove,
}) => {
  const [editText, setEditText] = useState(item.text);
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    if (isEditing) {
      setEditText(item.text);
      setEditError(null);
    }
  }, [isEditing, item.text]);

  const handleApply = () => {
    if (disabled) return;
    const result = validatePlanItemText(editText);
    if (!result.ok) {
      setEditError(result.error);
      return;
    }
    setEditError(null);
    onApplyEdit(item.id, result.text);
  };

  const editErrorId = `study-plan-edit-error-${item.id}`;

  return (
    <li data-task-id={item.id} className="rounded-xl bg-surface-2 p-3 space-y-2">
      <div className="flex items-start gap-2">
        <label className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center">
          <input
            type="checkbox"
            checked={item.done}
            disabled={disabled}
            onChange={() => onToggleDone(item.id)}
            aria-label={
              item.done
                ? `Mark "${item.text}" as not done`
                : `Mark "${item.text}" as done`
            }
            className="size-4 rounded border-control accent-primary"
          />
        </label>

        {isEditing ? (
          <div className="min-w-0 flex-1 space-y-2">
            <Input
              aria-label="Edit task text"
              value={editText}
              disabled={disabled}
              onChange={(e) => {
                setEditText(e.target.value);
                if (editError) setEditError(null);
              }}
              onKeyDown={(e) => {
                if (disabled) return;
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  onCancelEdit();
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApply();
                }
              }}
              aria-invalid={Boolean(editError)}
              aria-describedby={editError ? editErrorId : undefined}
            />
            {editError && (
              <p id={editErrorId} className="text-xs text-danger">
                {editError}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" disabled={disabled} onClick={handleApply}>
                Apply
              </Button>
              <Button type="button" variant="ghost" disabled={disabled} onClick={onCancelEdit}>
                Cancel edit
              </Button>
            </div>
          </div>
        ) : (
          <div className="min-w-0 flex-1 flex flex-wrap items-center gap-2 pt-2">
            <span
              className={
                item.done
                  ? 'min-w-0 flex-1 break-words text-sm text-fg-muted line-through'
                  : 'min-w-0 flex-1 break-words text-sm text-fg'
              }
            >
              {item.text}
            </span>
            {isCurrent && <Badge variant="primary">Current</Badge>}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pl-2">
        <Button
          type="button"
          variant={isCurrent ? 'soft' : 'secondary'}
          aria-pressed={isCurrent}
          disabled={item.done || disabled}
          aria-label={
            isCurrent
              ? `Clear "${item.text}" as current task`
              : `Set current: "${item.text}" as current task`
          }
          onClick={() => onToggleCurrent(item.id)}
        >
          {isCurrent ? 'Current' : 'Set current'}
        </Button>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={index === 0 || disabled}
            aria-label={`Move "${item.text}" up`}
            title="Move up"
            onClick={() => onMove(index, -1)}
          >
            <ArrowUp size={16} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={index === totalCount - 1 || disabled}
            aria-label={`Move "${item.text}" down`}
            title="Move down"
            onClick={() => onMove(index, 1)}
          >
            <ArrowDown size={16} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            aria-label={`Edit "${item.text}"`}
            title="Edit"
            onClick={() => onStartEdit(item.id)}
          >
            <Pencil size={16} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            aria-label={`Remove "${item.text}"`}
            title="Remove"
            onClick={() => onRemove(item.id)}
          >
            <Trash2 size={16} aria-hidden="true" />
          </Button>
        </div>
      </div>
    </li>
  );
};
