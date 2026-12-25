import React, { type FormEvent } from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';

const MAX_ANSWER_LENGTH = 4000;

interface AnswerFormProps {
  isAnonymous: boolean;
  hasMyAnswer: boolean;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => Promise<void>;
  error: string;
  isSubmitting: boolean;
}

export const AnswerForm: React.FC<AnswerFormProps> = ({
  isAnonymous,
  hasMyAnswer,
  value,
  onChange,
  onSubmit,
  error,
  isSubmitting,
}) => {
  if (hasMyAnswer) {
    return (
      <Card>
        <p className="text-sm text-fg-muted max-w-prose">
          You answered this. To change it, delete your answer and write a new one.
        </p>
      </Card>
    );
  }

  const charCount = [...value].length;
  const trimmed = value.trim();
  const tooLong = charCount > MAX_ANSWER_LENGTH;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || tooLong || isSubmitting) return;
    void onSubmit();
  }

  return (
    <Card>
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="board-answer-body" className="block mb-2">
            Your answer
          </Label>
          <Textarea
            id="board-answer-body"
            rows={4}
            maxLength={MAX_ANSWER_LENGTH}
            value={value}
            disabled={isSubmitting}
            aria-invalid={Boolean(error) || tooLong}
            onChange={(e) => onChange(e.target.value)}
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
            <div className="space-y-1 max-w-prose">
              <p>Everyone signed in can read your answer, with your name.</p>
              {isAnonymous && <p>This holds for the person who asked, too.</p>}
            </div>
            <span className="tabular-nums shrink-0">
              {charCount} / {MAX_ANSWER_LENGTH}
            </span>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger flex items-start gap-2"
          >
            <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <Button
            type="submit"
            variant="default"
            disabled={!trimmed || tooLong || isSubmitting}
          >
            {isSubmitting ? 'Posting...' : 'Post answer'}
          </Button>
        </div>
      </form>
    </Card>
  );
};
