import React, { useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '../../../../components/ui/button';
import { Label } from '../../../../components/ui/label';
import { Textarea } from '../../../../components/ui/textarea';
import type { CommandResult } from '../../state/RoomProvider';

interface AskFormProps {
  selfName: string;
  isAnonymous: boolean;
  onAnonymousChange: (isAnonymous: boolean) => void;
  onAsk: (body: string, isAnonymous: boolean) => Promise<CommandResult>;
}

export const AskForm: React.FC<AskFormProps> = ({
  selfName,
  isAnonymous,
  onAnonymousChange,
  onAsk,
}) => {
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmed = body.trim();
    if (!trimmed) {
      setError('Please enter a question.');
      return;
    }
    setIsSubmitting(true);
    setError('');
    try {
      const res = await onAsk(trimmed, isAnonymous);
      if (res.ok) {
        setBody('');
      } else {
        setError(res.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 border-b border-line pb-4">
      <div>
        <Label htmlFor="room-ask-question" className="mb-2">
          Ask a question
        </Label>
        <Textarea
          id="room-ask-question"
          rows={1}
          value={body}
          maxLength={1000}
          disabled={isSubmitting}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Ask the room a question..."
          className="min-h-12"
        />
      </div>

      <fieldset className="space-y-1">
        <legend className="sr-only">Question visibility</legend>
        <div className="flex items-center gap-2 flex-wrap">
          <label className="min-h-11 flex items-center gap-2 px-2 text-sm text-fg-muted hover:text-fg transition-colors duration-[var(--duration-interact)] ease-[var(--ease-interact)] rounded-xl">
            <input
              type="radio"
              name="ask-visibility"
              checked={!isAnonymous}
              disabled={isSubmitting}
              onChange={() => onAnonymousChange(false)}
              className="accent-primary"
            />
            <span>With my name</span>
          </label>
          <label className="min-h-11 flex items-center gap-2 px-2 text-sm text-fg-muted hover:text-fg transition-colors duration-[var(--duration-interact)] ease-[var(--ease-interact)] rounded-xl">
            <input
              type="radio"
              name="ask-visibility"
              checked={isAnonymous}
              disabled={isSubmitting}
              onChange={() => onAnonymousChange(true)}
              className="accent-primary"
            />
            <span>Anonymously</span>
          </label>
        </div>
      </fieldset>

      {isAnonymous && (
        <p className="text-xs text-fg-muted bg-surface-2 rounded-xl p-3">
          Nobody in the room can see your name, not even the host. In a small room, people may still guess it was you. If you answer your own question, that answer shows your name.
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}

      <Button type="submit" variant="soft" disabled={isSubmitting} className="w-full">
        {isAnonymous ? 'Ask anonymously' : `Ask as ${selfName}`}
      </Button>
    </form>
  );
};
