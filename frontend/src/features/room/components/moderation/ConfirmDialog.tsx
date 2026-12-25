import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from '../../../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../../../components/ui/dialog';
import type { CommandResult } from '../../state/RoomProvider';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  text?: string;
  confirmLabel: string;
  busyLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<CommandResult>;
  onClose: () => void;
  onAfterCloseFocus?: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  text,
  confirmLabel,
  busyLabel,
  destructive = true,
  onConfirm,
  onClose,
  onAfterCloseFocus,
}) => {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlightRef = useRef(false);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) {
      setIsBusy(false);
      setError('');
      inFlightRef.current = false;
    }
  }, [open]);

  async function handleConfirm() {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsBusy(true);
    setError('');
    try {
      const res = await onConfirm();
      if (res.ok) {
        onClose();
      } else if (res.message) {
        setError(res.message);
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
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancelRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (onAfterCloseFocus) {
            event.preventDefault();
            onAfterCloseFocus();
          }
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        {text && <p className="text-sm text-fg-muted max-w-prose">{text}</p>}
        {error && (
          <div
            role="alert"
            className="rounded-xl bg-danger-tint text-danger px-4 py-3 flex items-start gap-2 text-sm"
          >
            <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        <div className="grid grid-cols-2 sm:flex sm:justify-end gap-3 pt-2">
          <Button
            ref={cancelRef}
            type="button"
            variant="secondary"
            disabled={isBusy}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={destructive ? 'destructive' : 'default'}
            disabled={isBusy}
            onClick={() => void handleConfirm()}
          >
            {isBusy ? busyLabel : confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
