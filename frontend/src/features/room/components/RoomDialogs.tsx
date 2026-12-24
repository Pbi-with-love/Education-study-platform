import React from 'react';
import type { Room } from '@nexus/contracts';
import type { useRoomAccess } from '../hooks/useRoomAccess';
import type { Role } from '../state/moderation';
import { InviteDialog } from './access/InviteDialog';
import { ConfirmDialog } from './moderation/ConfirmDialog';

export type RoomDialogState =
  | { kind: 'invite' }
  | { kind: 'manage' }
  | {
      kind: 'confirm';
      action: 'kick' | 'ban';
      target: { userId: string; name: string; role: Role };
    }
  | null;

interface RoomDialogsProps {
  isActive: boolean;
  room: Room;
  isStaff: boolean;
  dialog: RoomDialogState;
  access: ReturnType<typeof useRoomAccess>;
  onClose: () => void;
  onRestoreFocus?: () => void;
}

export const RoomDialogs: React.FC<RoomDialogsProps> = ({
  isActive,
  room,
  isStaff,
  dialog,
  access,
  onClose,
  onRestoreFocus,
}) => {
  if (!isActive || !dialog) return null;

  if (dialog.kind === 'invite') {
    const canShowInvite = room.visibility === 'public' || isStaff;
    return (
      <InviteDialog
        open={canShowInvite}
        room={room}
        invites={access.invites}
        isAccessLoading={access.isAccessLoading}
        accessError={access.accessError}
        busyKey={access.busyKey}
        actionError={access.actionError}
        onRetryAccess={access.refetchAccess}
        onCreateInvite={access.createInviteLink}
        onWithdrawInvite={access.withdrawInvite}
        onClose={onClose}
      />
    );
  }

  if (dialog.kind === 'confirm') {
    const isBan = dialog.action === 'ban';
    return (
      <ConfirmDialog
        open
        title={isBan ? `Ban ${dialog.target.name}?` : `Remove ${dialog.target.name} from the room?`}
        text={
          isBan
            ? 'They cannot come back until you unban them.'
            : 'They can come back.'
        }
        confirmLabel={isBan ? 'Ban' : 'Remove from room'}
        busyLabel={isBan ? 'Banning...' : 'Removing...'}
        destructive
        onConfirm={() =>
          access.runMemberCommand(dialog.target.userId, { action: dialog.action })
        }
        onClose={onClose}
        onAfterCloseFocus={onRestoreFocus}
      />
    );
  }

  return null;
};
