import React from 'react';
import { Check, Circle } from 'lucide-react';
import type { Goal } from '@nexus/contracts';
import { Button } from '../../../../components/ui/button';
import { goalProgressText } from '../../state/goals';

interface GoalListProps {
  goals: Goal[];
  isOwn?: boolean;
  isLurking?: boolean;
  busyGoalIds?: ReadonlySet<string>;
  onToggleGoal?: (goalId: string, done: boolean) => void;
  onEditGoals?: () => void;
}

export const GoalList: React.FC<GoalListProps> = ({
  goals,
  isOwn = false,
  isLurking = false,
  busyGoalIds,
  onToggleGoal,
  onEditGoals,
}) => {
  if (goals.length === 0) return null;

  const canEdit = isOwn && !isLurking;

  return (
    <div className="space-y-2 min-w-0">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-xs text-fg-muted tabular-nums">{goalProgressText(goals)}</p>
        {canEdit && onEditGoals && (
          <Button type="button" variant="ghost" onClick={onEditGoals}>
            Edit goals
          </Button>
        )}
      </div>

      <ul className="space-y-1">
        {goals.map((goal) => {
          const isBusy = busyGoalIds?.has(goal.id) ?? false;
          const statusIcon = goal.done ? (
            <Check size={14} className="text-success shrink-0 mt-1" aria-hidden="true" />
          ) : (
            <Circle size={14} className="text-fg-subtle shrink-0 mt-1" aria-hidden="true" />
          );

          if (canEdit) {
            return (
              <li key={goal.id}>
                <label className="min-h-11 flex items-start gap-2 py-1 text-xs text-fg rounded-xl">
                  <input
                    type="checkbox"
                    checked={goal.done}
                    disabled={isBusy}
                    onChange={() => {
                      if (!isBusy) {
                        onToggleGoal?.(goal.id, !goal.done);
                      }
                    }}
                    className="mt-1 size-4 shrink-0"
                  />
                  {statusIcon}
                  <span className="sr-only">{goal.done ? 'Completed' : 'Not completed'}</span>
                  <span
                    className={
                      goal.done
                        ? 'line-through text-fg-muted break-words min-w-0'
                        : 'text-fg break-words min-w-0'
                    }
                  >
                    {goal.text}
                  </span>
                </label>
              </li>
            );
          }

          return (
            <li key={goal.id} className="flex items-start gap-2 py-1 text-xs">
              {statusIcon}
              <span className="sr-only">{goal.done ? 'Completed' : 'Not completed'}</span>
              <span
                className={
                  goal.done
                    ? 'line-through text-fg-muted break-words min-w-0'
                    : 'text-fg break-words min-w-0'
                }
              >
                {goal.text}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
