import React, { type FormEvent, useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import type { PublishableQuestion } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { Label } from '../../components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import { Textarea } from '../../components/ui/textarea';
import { topicChoices, type TopicChoice } from './rules';

const MAX_QUESTION_LENGTH = 1000;

export interface PublishDraft {
  body: string;
  topicId: string;
}

interface PublishDialogProps {
  open: boolean;
  question: PublishableQuestion | null;
  topics: readonly TopicChoice[];
  topicsError?: boolean;
  topicsFetching?: boolean;
  onRetryTopics?: () => void;
  myDisplayName: string;
  draft: PublishDraft;
  onDraftChange: (draft: PublishDraft) => void;
  onSubmit: (payload: {
    questionId: string;
    body: string;
    topicId: string;
  }) => Promise<{ ok: true } | { ok: false; message: string }>;
  onClose: () => void;
  onAfterCloseFocus?: () => void;
}

export const PublishDialog: React.FC<PublishDialogProps> = ({
  open,
  question,
  topics,
  topicsError = false,
  topicsFetching = false,
  onRetryTopics,
  myDisplayName,
  draft,
  onDraftChange,
  onSubmit,
  onClose,
  onAfterCloseFocus,
}) => {
  const [fieldError, setFieldError] = useState<'body' | 'topic' | null>(null);
  const [serverError, setServerError] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!open) {
      setFieldError(null);
      setServerError('');
      setIsBusy(false);
      inFlightRef.current = false;
    }
  }, [open]);

  if (!question) return null;

  const choices = topicChoices(topics, question.topic);
  const charCount = [...draft.body].length;
  const trimmedBody = draft.body.trim();
  const submitLabel = question.isAnonymous
    ? 'Publish anonymously'
    : `Publish as ${myDisplayName}`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question || inFlightRef.current) return;

    if (!trimmedBody || charCount > MAX_QUESTION_LENGTH) {
      setFieldError('body');
      return;
    }
    if (!draft.topicId) {
      setFieldError('topic');
      return;
    }

    inFlightRef.current = true;
    setIsBusy(true);
    setFieldError(null);
    setServerError('');
    try {
      const res = await onSubmit({
        questionId: question.questionId,
        body: trimmedBody,
        topicId: draft.topicId,
      });
      if (res.ok) {
        onClose();
      } else {
        setServerError(res.message);
      }
    } finally {
      inFlightRef.current = false;
      setIsBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !isBusy) onClose();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          if (onAfterCloseFocus) {
            event.preventDefault();
            onAfterCloseFocus();
          }
        }}
      >
        <DialogTitle>Put on the board</DialogTitle>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
          <div>
            <Label htmlFor="publish-question-body" className="block mb-2">
              Question
            </Label>
            <Textarea
              id="publish-question-body"
              rows={4}
              maxLength={MAX_QUESTION_LENGTH}
              disabled={isBusy}
              value={draft.body}
              aria-invalid={fieldError === 'body'}
              onChange={(e) => {
                onDraftChange({ ...draft, body: e.target.value });
                if (fieldError === 'body') setFieldError(null);
              }}
            />
            <div className="mt-1 flex items-center justify-between gap-2 text-xs text-fg-muted">
              {fieldError === 'body' ? (
                <span className="text-danger">Write between 1 and 1000 characters.</span>
              ) : (
                <span />
              )}
              <span className="tabular-nums">
                {charCount} / {MAX_QUESTION_LENGTH}
              </span>
            </div>
          </div>

          <div>
            <Label htmlFor="publish-question-topic" className="block mb-2">
              Topic
            </Label>
            <Select
              value={draft.topicId}
              disabled={isBusy}
              onValueChange={(value) => {
                onDraftChange({ ...draft, topicId: value });
                if (fieldError === 'topic') setFieldError(null);
              }}
            >
              <SelectTrigger id="publish-question-topic" aria-label="Topic">
                <SelectValue placeholder="Choose a topic" />
              </SelectTrigger>
              <SelectContent>
                {choices.map((topic) => (
                  <SelectItem key={topic.id} value={topic.id}>
                    {topic.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldError === 'topic' && (
              <p className="mt-1 text-xs text-danger">Choose a topic.</p>
            )}
            {topicsError && (
              <div
                role="alert"
                className="mt-2 rounded-xl bg-danger-tint px-3 py-2 text-xs text-danger flex flex-wrap items-center justify-between gap-2"
              >
                <span className="flex items-center gap-2">
                  <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
                  <span>Could not load this. Try again.</span>
                </span>
                {onRetryTopics && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={topicsFetching}
                    onClick={onRetryTopics}
                  >
                    Try again
                  </Button>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-xl bg-surface-2 p-3 text-xs text-fg-muted max-w-prose">
            <p>
              Take out names of people, rooms and groups. Everyone signed in to Nexus can read this.
            </p>
            <p>
              {question.isAnonymous
                ? 'People from the room may recognise it and guess that it was you.'
                : 'People from the room may recognise it.'}
            </p>
            <p>
              It stays if you delete your account, without your name. Withdraw it first if you want
              it gone.
            </p>
            <p>You asked it this way in the room, so it stays this way.</p>
          </div>

          {serverError && (
            <div
              role="alert"
              className="rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger flex items-start gap-2"
            >
              <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
              <span>{serverError}</span>
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-2">
            <Button type="button" variant="secondary" disabled={isBusy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="default" disabled={isBusy} className="max-w-full truncate">
              {isBusy ? 'Publishing...' : submitLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
