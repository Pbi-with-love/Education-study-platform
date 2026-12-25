import React, { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { RadioRows } from '../chat';

export interface PinTarget {
  messageId: string;
  body: string;
  contributorName: string;
}

export type PinSubmitResult =
  | { ok: true; alreadyPinned: boolean }
  | { ok: false; message: string };

interface PinDialogProps {
  open: boolean;
  target: PinTarget | null;
  group?: { id: string; name: string } | null;
  onSubmit: (messageId: string, share: 'private' | 'group') => Promise<PinSubmitResult>;
  onOpenNotes: () => void;
  onClose: () => void;
  onAfterCloseFocus?: () => void;
}

export const PinDialog: React.FC<PinDialogProps> = ({
  open,
  target,
  group = null,
  onSubmit,
  onOpenNotes,
  onClose,
  onAfterCloseFocus,
}) => {
  const [share, setShare] = useState<'private' | 'group'>('private');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!open) {
      setShare('private');
      setIsBusy(false);
      setError('');
      inFlightRef.current = false;
    }
  }, [open, target?.messageId]);

  if (!target) return null;

  const options = group
    ? [
        { value: 'private', label: 'Only me' },
        { value: 'group', label: `My group ${group.name}` },
      ]
    : [{ value: 'private', label: 'Only me' }];

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!target || inFlightRef.current) return;
    inFlightRef.current = true;
    setIsBusy(true);
    setError('');
    try {
      const res = await onSubmit(target.messageId, share);
      if (res.ok) {
        onClose();
        toast(res.alreadyPinned ? 'You already pinned this.' : 'Pinned.', {
          action: {
            label: 'Open notes',
            onClick: onOpenNotes,
          },
        });
      } else {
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
        onCloseAutoFocus={(event) => {
          if (onAfterCloseFocus) {
            event.preventDefault();
            onAfterCloseFocus();
          }
        }}
      >
        <DialogTitle>Pin as note</DialogTitle>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
          <div className="bg-surface-2 rounded-xl p-3 space-y-1">
            <p className="text-sm text-fg whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
              {target.body}
            </p>
            <p className="text-xs text-fg-muted">{target.contributorName || 'Deleted user'}</p>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-bold text-fg">Who can see it</legend>
            <RadioRows
              name="pin-share"
              value={share}
              disabled={isBusy}
              options={options}
              onChange={(val) => setShare(val === 'group' ? 'group' : 'private')}
            />
          </fieldset>

          <p className="text-xs text-fg-muted max-w-prose">
            If the message is deleted, this note goes too.
          </p>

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
            <Button type="button" variant="secondary" disabled={isBusy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isBusy}>
              {isBusy ? 'Pinning...' : 'Pin'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
