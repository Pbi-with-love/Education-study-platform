import React, { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { BoardReportPayload, NoteReportPayload, PostReportPayload, ReportPayload } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { reportReason } from './contentRules';
import { RadioRows } from './RadioRows';

const REPORT_REASONS = [
  'Harassment or hate',
  'Spam',
  'Inappropriate content',
  'Something else',
] as const;

const ROOM_PRIVACY_TEXT =
  'The host and moderators of this room and the admins of Nexus can read your report. They do not see who sent it, and nobody sees reports about themselves.';

export type ReportSubmitResult = { ok: true } | { ok: false; message: string };

export interface ReportTarget {
  targetType: 'message' | 'question' | 'user';
  targetId: string;
  previewText: string;
  title: string;
}

interface ReportDialogProps {
  open: boolean;
  roomId?: string;
  groupId?: string;
  noteId?: string;
  postId?: string;
  boardQuestionId?: string;
  boardAnswerId?: string;
  privacyText?: string;
  target: ReportTarget | null;
  onSubmit?: (payload: ReportPayload) => Promise<ReportSubmitResult>;
  onSubmitPost?: (payload: PostReportPayload) => Promise<ReportSubmitResult>;
  onSubmitNote?: (payload: NoteReportPayload) => Promise<ReportSubmitResult>;
  onSubmitBoard?: (payload: BoardReportPayload) => Promise<ReportSubmitResult>;
  onClose: () => void;
  onAfterCloseFocus?: () => void;
}

export const ReportDialog: React.FC<ReportDialogProps> = ({
  open,
  roomId,
  groupId,
  noteId,
  postId,
  boardQuestionId,
  boardAnswerId,
  privacyText = ROOM_PRIVACY_TEXT,
  target,
  onSubmit,
  onSubmitNote,
  onSubmitPost,
  onSubmitBoard,
  onClose,
  onAfterCloseFocus,
}) => {
  const [choice, setChoice] = useState('');
  const [details, setDetails] = useState('');
  const [fieldError, setFieldError] = useState<'choice' | 'details' | null>(null);
  const [serverError, setServerError] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const inFlightRef = useRef(false);
  const fieldsetRef = useRef<HTMLFieldSetElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) {
      setChoice('');
      setDetails('');
      setFieldError(null);
      setServerError('');
      setIsBusy(false);
      inFlightRef.current = false;
    }
  }, [open]);

  if (!target) return null;

  const isOther = choice === 'Something else';
  const maxDetailsLength = choice ? Math.max(0, 500 - choice.length - 2) : 500;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!target || inFlightRef.current) return;

    if (!choice) {
      setFieldError('choice');
      fieldsetRef.current?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus();
      return;
    }

    if (isOther && !details.trim()) {
      setFieldError('details');
      textareaRef.current?.focus();
      return;
    }

    inFlightRef.current = true;
    setIsBusy(true);
    setFieldError(null);
    setServerError('');
    try {
      let res: ReportSubmitResult;
      if (postId && onSubmitPost) {
        res = await onSubmitPost({ postId, reason: reportReason(choice, details) });
      } else if (boardQuestionId && onSubmitBoard) {
        res = await onSubmitBoard({
          boardQuestionId,
          reason: reportReason(choice, details),
        });
      } else if (boardAnswerId && onSubmitBoard) {
        res = await onSubmitBoard({
          boardAnswerId,
          reason: reportReason(choice, details),
        });
      } else if (noteId && onSubmitNote) {
        res = await onSubmitNote({
          noteId,
          reason: reportReason(choice, details),
        });
      } else if (onSubmit) {
        const payload: ReportPayload = groupId
          ? {
              groupId,
              targetType: target.targetType === 'user' ? 'user' : 'message',
              targetId: target.targetId,
              reason: reportReason(choice, details),
            }
          : {
              roomId: roomId ?? '',
              targetType: target.targetType,
              targetId: target.targetId,
              reason: reportReason(choice, details),
            };
        res = await onSubmit(payload);
      } else {
        return;
      }
      if (res.ok) {
        onClose();
        toast('Thanks. Your report was sent.');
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
        <DialogTitle>{target.title}</DialogTitle>

        <form onSubmit={(e) => void handleSubmit(e)} className="min-w-0 space-y-4" noValidate>
          <div className="bg-surface-2 rounded-xl p-3">
            <p className="text-sm text-fg line-clamp-4 [overflow-wrap:anywhere]">{target.previewText}</p>
          </div>

          <fieldset ref={fieldsetRef} className="space-y-2">
            <legend className="text-sm font-bold text-fg">Why are you reporting this?</legend>
            <RadioRows
              name="report-reason"
              value={choice}
              disabled={isBusy}
              options={REPORT_REASONS.map((r) => ({ value: r, label: r }))}
              onChange={(val) => {
                setChoice(val);
                if (fieldError === 'choice') setFieldError(null);
              }}
            />
            {fieldError === 'choice' && (
              <p className="text-sm text-danger">Choose a reason.</p>
            )}
          </fieldset>

          <div>
            <Label htmlFor="report-details" className="block mb-2">
              Tell us more{isOther ? '' : ' (optional)'}
            </Label>
            <Textarea
              ref={textareaRef}
              id="report-details"
              rows={3}
              maxLength={maxDetailsLength}
              disabled={isBusy}
              value={details}
              aria-invalid={fieldError === 'details'}
              aria-describedby={fieldError === 'details' ? 'report-details-error' : undefined}
              onChange={(e) => {
                setDetails(e.target.value);
                if (fieldError === 'details') setFieldError(null);
              }}
            />
            {fieldError === 'details' && (
              <p id="report-details-error" className="text-sm text-danger mt-1">
                Please describe the problem.
              </p>
            )}
          </div>

          <p className="text-xs text-fg-muted max-w-prose">{privacyText}</p>

          {serverError && (
            <div
              role="alert"
              className="rounded-xl bg-danger-tint text-danger px-4 py-3 flex items-start gap-2 text-sm"
            >
              <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
              <span>{serverError}</span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:flex sm:justify-end gap-3 pt-2">
            <Button type="button" variant="secondary" disabled={isBusy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isBusy}>
              {isBusy ? 'Sending...' : 'Send report'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
