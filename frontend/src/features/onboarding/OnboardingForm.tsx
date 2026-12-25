import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import {
  GOAL_MAX,
  MAX_TOPICS,
  canSave,
  goalLength,
  type OnboardingDraft,
  type StudyLevel,
  type TopicOption,
} from './state';

export type { TopicOption };

export interface OnboardingFormProps {
  topics: readonly TopicOption[] | null;
  initial: OnboardingDraft;
  isSaving: boolean;
  isSkipping?: boolean;
  errorMessage?: string;
  statusMessage?: string;
  onSave: (answer: OnboardingDraft) => void;
  onSkip?: () => void;
  onChange?: () => void;
}

const LEVELS: readonly { value: StudyLevel; label: string }[] = [
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'advanced', label: 'Advanced' },
];

/** Onboarding topic, level, and goal form initialized from saved answers on mount. */
export function OnboardingForm({
  topics,
  initial,
  isSaving,
  isSkipping = false,
  errorMessage,
  statusMessage,
  onSave,
  onSkip,
  onChange,
}: OnboardingFormProps) {
  const [draft, setDraft] = useState<OnboardingDraft>(initial);
  const limitId = useId();
  const goalId = useId();
  const saveBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasSavingRef = useRef(false);

  useEffect(() => {
    if (wasSavingRef.current && !isSaving) {
      saveBtnRef.current?.focus();
    }
    wasSavingRef.current = isSaving;
  }, [isSaving]);

  const count = goalLength(draft.goal);
  const goalOverLimit = count > GOAL_MAX;
  const atLimit = draft.topicIds.length >= MAX_TOPICS;
  const busy = isSaving || isSkipping;

  function updateDraft(updater: (prev: OnboardingDraft) => OnboardingDraft) {
    setDraft(updater);
    onChange?.();
  }

  function toggleTopic(id: string) {
    updateDraft((prev) => {
      if (prev.topicIds.includes(id)) {
        return { ...prev, topicIds: prev.topicIds.filter((item) => item !== id) };
      }
      if (prev.topicIds.length >= MAX_TOPICS) {
        return prev;
      }
      return { ...prev, topicIds: [...prev.topicIds, id] };
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave(draft) || busy || topics === null) return;
    onSave(draft);
  }

  if (topics !== null && topics.length === 0) {
    return (
      <form onSubmit={handleSubmit} className="space-y-6">
        <p className="text-sm text-fg-muted">There are no topics yet.</p>

        {errorMessage && (
          <div role="alert" className="bg-danger-tint text-danger rounded-xl p-3 text-sm">
            {errorMessage}
          </div>
        )}

        {statusMessage && (
          <p role="status" className="text-sm text-success">
            {statusMessage}
          </p>
        )}

        {onSkip && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <Button type="button" variant="ghost" onClick={onSkip} disabled={busy}>
              Skip for now
            </Button>
          </div>
        )}
      </form>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <fieldset className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <legend className="text-sm font-bold text-fg">Topics</legend>
          <p id={limitId} aria-live="polite" className="text-xs text-fg-muted">
            {atLimit
              ? `${MAX_TOPICS} of ${MAX_TOPICS} chosen. Remove one to choose another.`
              : `${draft.topicIds.length} of ${MAX_TOPICS} chosen`}
          </p>
        </div>

        {topics === null ? (
          <div aria-hidden="true" className="flex flex-wrap gap-2">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="bg-surface-3 rounded-xl h-11 w-28" />
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {topics.map((topic) => {
              const selected = draft.topicIds.includes(topic.id);
              const limitBlocked = !selected && atLimit;
              return (
                <Button
                  key={topic.id}
                  type="button"
                  variant={selected ? 'soft' : 'secondary'}
                  aria-pressed={selected}
                  disabled={limitBlocked || busy}
                  aria-describedby={limitBlocked ? limitId : undefined}
                  onClick={() => toggleTopic(topic.id)}
                >
                  {selected && <Check size={16} aria-hidden="true" />}
                  {topic.name}
                </Button>
              );
            })}
          </div>
        )}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-bold text-fg">Your level</legend>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {LEVELS.map((option) => (
            <label
              key={option.value}
              className="bg-surface-2 border border-control rounded-xl px-4 min-h-12 flex items-center gap-3 text-sm text-fg"
            >
              <input
                type="radio"
                name="study-level"
                value={option.value}
                checked={draft.level === option.value}
                disabled={busy}
                onChange={() => updateDraft((prev) => ({ ...prev, level: option.value }))}
                className="accent-primary"
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <Label htmlFor={goalId}>Goal (optional)</Label>
          <span className="text-xs text-fg-muted tabular-nums">
            {count} / {GOAL_MAX}
          </span>
        </div>
        <Textarea
          id={goalId}
          value={draft.goal}
          disabled={busy}
          onChange={(event) => updateDraft((prev) => ({ ...prev, goal: event.target.value }))}
          aria-invalid={goalOverLimit || undefined}
          placeholder="e.g. Prepare for systems interviews"
        />
        {goalOverLimit && <p className="text-xs text-danger">Use at most 300 characters.</p>}
      </div>

      {topics !== null && !canSave(draft) && (
        <p className="text-xs text-fg-muted">Choose at least one topic and a level.</p>
      )}

      {errorMessage && (
        <div role="alert" className="bg-danger-tint text-danger rounded-xl p-3 text-sm">
          {errorMessage}
        </div>
      )}

      {statusMessage && (
        <p role="status" className="text-sm text-success">
          {statusMessage}
        </p>
      )}

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <Button
          ref={saveBtnRef}
          type="submit"
          variant="default"
          disabled={!canSave(draft) || busy || topics === null}
        >
          {isSaving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {isSaving ? 'Saving...' : 'Save'}
        </Button>
        {onSkip && (
          <Button type="button" variant="ghost" onClick={onSkip} disabled={busy}>
            Skip for now
          </Button>
        )}
      </div>
    </form>
  );
}
