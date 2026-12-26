import React, { useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '../../../../components/ui/button';
import { Input } from '../../../../components/ui/input';
import { Label } from '../../../../components/ui/label';
import {
  ACTIVITY_MAX_LENGTH,
  ACTIVITY_PRESETS,
  ACTIVITY_VISIBILITY_NOTE,
  AVAILABILITY_CONFIG,
  AVAILABILITY_ORDER,
} from '../../constants';
import { validateActivity } from '../../state/presence';
import type { CommandResult } from '../../state/RoomProvider';
import type { StudyAvailability, StudyPresence } from '../../types';
import { AvailabilityIcon, PresenceBadge } from './PresenceBadge';

interface StudyPresenceControlsProps {
  confirmedPresence: StudyPresence;
  isUpdating?: boolean;
  serverError?: string;
  onClearServerError?: () => void;
  onUpdatePresence: (next: StudyPresence) => Promise<CommandResult>;
}

const ACTIVITY_INPUT_ID = 'study-activity-input';
const ACTIVITY_HINT_ID = 'study-activity-hint';
const ACTIVITY_ERROR_ID = 'study-activity-error';

const TOGGLE_SELECTED_CLASS =
  'bg-surface-3 border-control text-fg enabled:hover:bg-surface-3-hover enabled:active:bg-surface-3-active';
const TOGGLE_UNSELECTED_CLASS =
  'bg-surface-2 border-transparent text-fg-muted enabled:hover:bg-surface-2-hover enabled:hover:text-fg enabled:active:bg-surface-1';

export const StudyPresenceControls: React.FC<StudyPresenceControlsProps> = ({
  confirmedPresence,
  isUpdating = false,
  serverError = '',
  onClearServerError,
  onUpdatePresence,
}) => {
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [draftActivity, setDraftActivity] = useState('');
  const [validationError, setValidationError] = useState('');

  const confirmedAvailability = confirmedPresence.availability;
  const confirmedActivity = confirmedPresence.activity;
  const activeError = validationError || serverError;
  const trimmedLength = draftActivity.trim().length;

  async function handleSelectAvailability(availability: StudyAvailability): Promise<void> {
    if (isUpdating) return;
    setValidationError('');
    onClearServerError?.();
    await onUpdatePresence(
      confirmedActivity ? { availability, activity: confirmedActivity } : { availability },
    );
  }

  async function handleSelectPreset(preset: string): Promise<void> {
    if (isUpdating) return;
    setValidationError('');
    onClearServerError?.();
    await onUpdatePresence({
      availability: confirmedAvailability,
      activity: preset,
    });
  }

  async function handleCustomSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (isUpdating) return;
    const validation = validateActivity(draftActivity);
    if (!validation.ok) {
      setValidationError(validation.error);
      return;
    }
    setValidationError('');
    onClearServerError?.();
    await onUpdatePresence({
      availability: confirmedAvailability,
      activity: validation.value,
    });
  }

  async function handleClearActivity(): Promise<void> {
    if (isUpdating) return;
    setValidationError('');
    onClearServerError?.();
    const res = await onUpdatePresence({ availability: confirmedAvailability });
    if (res.ok) {
      setDraftActivity('');
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap min-w-0">
        <PresenceBadge availability={confirmedAvailability} />
        {confirmedActivity && (
          <span className="text-xs text-fg-muted truncate min-w-0" title={confirmedActivity}>
            {confirmedActivity}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {AVAILABILITY_ORDER.map((key) => {
          const cfg = AVAILABILITY_CONFIG[key];
          const selected = confirmedAvailability === key;
          const isFullWidth = key === 'break';
          return (
            <button
              key={key}
              type="button"
              aria-pressed={selected}
              disabled={isUpdating}
              onClick={() => void handleSelectAvailability(key)}
              className={`min-h-11 min-w-0 px-1 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 border disabled:opacity-50 ${
                selected ? TOGGLE_SELECTED_CLASS : TOGGLE_UNSELECTED_CLASS
              }${isFullWidth ? ' col-span-2' : ''}`}
            >
              <AvailabilityIcon availability={key} />
              <span>{cfg.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          aria-expanded={isEditorOpen}
          onClick={() => setIsEditorOpen((prev) => !prev)}
          className="flex-1 min-w-0 text-xs px-3"
        >
          {confirmedActivity ? 'Change activity' : 'Add activity'}
        </Button>
        {confirmedActivity && (
          <Button
            type="button"
            variant="ghost"
            disabled={isUpdating}
            onClick={() => void handleClearActivity()}
            className="shrink-0 min-w-11 text-xs px-3"
          >
            Clear
          </Button>
        )}
      </div>

      {isEditorOpen && (
        <div className="pt-3 border-t border-line space-y-3">
          <p className="text-xs text-fg-muted">{ACTIVITY_VISIBILITY_NOTE}</p>

          <div className="flex flex-wrap gap-2">
            {ACTIVITY_PRESETS.map((preset) => {
              const selected = confirmedActivity === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={selected}
                  disabled={isUpdating}
                  onClick={() => void handleSelectPreset(preset)}
                  className={`min-h-11 px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center border disabled:opacity-50 ${
                    selected ? TOGGLE_SELECTED_CLASS : TOGGLE_UNSELECTED_CLASS
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>

          <form onSubmit={(e) => void handleCustomSubmit(e)} className="space-y-2">
            <Label htmlFor={ACTIVITY_INPUT_ID} className="text-xs font-bold text-fg-muted">
              Custom activity
            </Label>
            <Input
              id={ACTIVITY_INPUT_ID}
              value={draftActivity}
              disabled={isUpdating}
              aria-invalid={Boolean(activeError)}
              aria-describedby={
                activeError ? `${ACTIVITY_HINT_ID} ${ACTIVITY_ERROR_ID}` : ACTIVITY_HINT_ID
              }
              placeholder="e.g. Chapter 4 notes"
              onChange={(e) => {
                setDraftActivity(e.target.value);
                if (validationError) setValidationError('');
                if (serverError) onClearServerError?.();
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <span
                id={ACTIVITY_HINT_ID}
                className={`text-xs tabular-nums ${
                  trimmedLength > ACTIVITY_MAX_LENGTH ? 'text-danger' : 'text-fg-muted'
                }`}
              >
                {trimmedLength}/{ACTIVITY_MAX_LENGTH}
              </span>
              <Button type="submit" variant="soft" disabled={isUpdating} className="text-xs px-4">
                Share
              </Button>
            </div>
          </form>
        </div>
      )}

      {activeError && (
        <p id={ACTIVITY_ERROR_ID} role="alert" className="text-xs text-danger">
          {activeError}
        </p>
      )}
    </div>
  );
};
