import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import type { Room, RoomInvite } from '@nexus/contracts';
import { Button } from '../../../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../../../components/ui/dialog';
import { Input } from '../../../../components/ui/input';
import { useCopyLink } from '../../../../components/ui/copy-link';
import type { CommandResult } from '../../state/RoomProvider';
import { ConfirmDialog } from '../../../../components/ui/confirm-dialog';
import { buildInviteUrl, InviteList } from './InviteList';

interface InviteDialogProps {
  open: boolean;
  room: Room;
  invites: RoomInvite[];
  isAccessLoading: boolean;
  accessError: string | null;
  busyKey: string | null;
  actionError: string;
  onRetryAccess: () => void;
  onCreateInvite: () => Promise<{ ok: true; invite: RoomInvite } | { ok: false; message: string }>;
  onWithdrawInvite: (inviteId: string) => Promise<CommandResult>;
  onClose: () => void;
  onAfterCloseFocus?: () => void;
}

export const InviteDialog: React.FC<InviteDialogProps> = ({
  open,
  room,
  invites,
  isAccessLoading,
  accessError,
  busyKey,
  actionError,
  onRetryAccess,
  onCreateInvite,
  onWithdrawInvite,
  onClose,
  onAfterCloseFocus,
}) => {
  const isPrivate = room.visibility !== 'public';
  const slugOrId = room.slug || room.id;
  const publicUrl = buildInviteUrl(slugOrId);
  const publicInputRef = useRef<HTMLInputElement | null>(null);
  const createBtnRef = useRef<HTMLButtonElement | null>(null);
  const [withdrawTarget, setWithdrawTarget] = useState<RoomInvite | null>(null);
  const { copy, needsManualCopy, shortcutText, clearManualCopy } = useCopyLink();

  useEffect(() => {
    if (!open) {
      setWithdrawTarget(null);
      clearManualCopy();
    }
  }, [clearManualCopy, open]);

  async function handleCreate() {
    if (busyKey === 'create-invite') return;
    const res = await onCreateInvite();
    if (res.ok) {
      const url = buildInviteUrl(slugOrId, res.invite.code);
      void copy(url, res.invite.id);
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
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
          <DialogTitle>Invite people</DialogTitle>

          {!isPrivate ? (
            <div className="space-y-4">
              <p className="text-sm text-fg-muted max-w-prose">
                Everyone can join with this link.
              </p>
              <Input
                ref={publicInputRef}
                readOnly
                value={publicUrl}
                aria-label="Room link"
                onFocus={(e) => e.currentTarget.select()}
              />
              {needsManualCopy === 'public' && (
                <p aria-live="polite" className="text-xs text-fg-muted">
                  {shortcutText}
                </p>
              )}
              <div className="grid grid-cols-2 sm:flex sm:justify-end gap-3 pt-2">
                <Button type="button" variant="secondary" onClick={onClose}>
                  Close
                </Button>
                <Button
                  type="button"
                  onClick={() => void copy(publicUrl, 'public', publicInputRef.current)}
                >
                  Copy link
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-fg-muted max-w-prose">
                Anyone with this link can join for 7 days, or until you withdraw it.
              </p>

              <div>
                <Button
                  ref={createBtnRef}
                  type="button"
                  disabled={busyKey === 'create-invite'}
                  onClick={() => void handleCreate()}
                >
                  {busyKey === 'create-invite' ? 'Creating link...' : 'Create invite link'}
                </Button>
              </div>

              {actionError && (
                <div
                  role="alert"
                  className="rounded-xl bg-danger-tint text-danger px-4 py-3 flex items-start gap-2 text-sm"
                >
                  <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
                  <span>{actionError}</span>
                </div>
              )}

              <InviteList
                roomSlugOrId={slugOrId}
                invites={invites}
                isLoading={isAccessLoading}
                error={accessError}
                busyKey={busyKey}
                needsManualCopy={needsManualCopy}
                shortcutText={shortcutText}
                onRetry={onRetryAccess}
                onCopy={(url, key, inputEl) => void copy(url, key, inputEl)}
                onWithdraw={setWithdrawTarget}
              />

              <div className="flex justify-end pt-2">
                <Button type="button" variant="secondary" onClick={onClose}>
                  Close
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(withdrawTarget)}
        title="Withdraw this link?"
        text="People who already joined can stay. Nobody else can use this link."
        confirmLabel="Withdraw"
        busyLabel="Withdrawing..."
        destructive
        onConfirm={() =>
          withdrawTarget
            ? onWithdrawInvite(withdrawTarget.id)
            : Promise.resolve({ ok: true })
        }
        onClose={() => setWithdrawTarget(null)}
        onAfterCloseFocus={() => createBtnRef.current?.focus()}
      />
    </>
  );
};
