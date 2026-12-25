import React, { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from './button';
import { Dialog, DialogContent, DialogTitle } from './dialog';
import { Label } from './label';
import { Textarea } from './textarea';

const MAX_LENGTH = 500;

interface ReasonDialogProps {
  open: boolean;
  title: string;
  text?: readonly string[];
  label?: string;
  confirmLabel: string;
  busyLabel: string;
  destructive?: boolean;
  /** More fields, inside a fieldset: start with its legend. */
  children?: React.ReactNode;
  /** `null` closes the dialog; a string is shown as the refusal and the text stays. */
  onSubmit: (reason: string) => Promise<string | null>;
  onClose: () => void;
  onAfterCloseFocus?: () => void;
}

export const ReasonDialog: React.FC<ReasonDialogProps> = ({
  open,
  title,
  text = [],
  label = 'Reason',
  confirmLabel,
  busyLabel,
  destructive = false,
  children,
  onSubmit,
  onClose,
  onAfterCloseFocus,
}) => {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const inFlightRef = useRef(false);
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);
  const id = useId();
  const noticeId = `${id}-notice`;
  // Code points, as the server counts them.
  const length = [...value.trim()].length;

  useEffect(() => {
    if (!open) {
      setValue('');
      setError('');
      setIsBusy(false);
      inFlightRef.current = false;
    }
  }, [open]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (inFlightRef.current) return;

    if (!length || length > MAX_LENGTH) {
      setError(length ? `Use at most ${MAX_LENGTH} characters.` : 'Write a reason.');
      fieldRef.current?.focus();
      return;
    }

    inFlightRef.current = true;
    setIsBusy(true);
    setError('');
    try {
      const refusal = await onSubmit(value.trim());
      if (refusal === null) onClose();
      else setError(refusal);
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
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          // A choice made above the field (a length of time) comes first.
          const content = event.currentTarget as HTMLElement;
          (content.querySelector<HTMLInputElement>('input:checked') ?? fieldRef.current)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (onAfterCloseFocus) {
            event.preventDefault();
            onAfterCloseFocus();
          }
        }}
      >
        <DialogTitle className="[overflow-wrap:anywhere]">{title}</DialogTitle>
        {text.map((line) => (
          <p key={line} className="text-sm text-fg-muted max-w-prose">
            {line}
          </p>
        ))}
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
          {children && <fieldset disabled={isBusy}>{children}</fieldset>}
          <div>
            <Label htmlFor={id} className="block mb-2">
              {label}
            </Label>
            <Textarea
              ref={fieldRef}
              id={id}
              rows={3}
              disabled={isBusy}
              value={value}
              aria-invalid={Boolean(error) && (!length || length > MAX_LENGTH)}
              aria-describedby={noticeId}
              onChange={(event) => {
                setValue(event.target.value);
                setError('');
              }}
            />
            <div className="flex justify-between gap-3 mt-1 text-xs text-fg-muted">
              <p id={noticeId}>All admins can read this in the log.</p>
              <span className="shrink-0 tabular-nums">
                {length} / {MAX_LENGTH}
              </span>
            </div>
          </div>
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-danger-tint text-danger px-4 py-3 flex items-start gap-2 text-sm"
            >
              <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          <div className="grid grid-cols-2 sm:flex sm:justify-end gap-3">
            <Button type="button" variant="secondary" disabled={isBusy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={isBusy}>
              {isBusy ? busyLabel : confirmLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
