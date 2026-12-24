import React from 'react';
import type { Room } from '@nexus/contracts';
import type { useRoomAccess } from '../hooks/useRoomAccess';
import { InviteDialog } from './access/InviteDialog';

export type RoomDialogState =
  | { kind: 'invite' }
  | { kind: 'manage' }
  | null;

interface RoomDialogsProps {
  isActive: boolean;
  room: Room;
  isStaff: boolean;
  dialog: RoomDialogState;
  access: ReturnType<typeof useRoomAccess>;
  onClose: () => void;
}

export const RoomDialogs: React.FC<RoomDialogsProps> = ({
  isActive,
  room,
  isStaff,
  dialog,
  access,
  onClose,
}) => {
  if (!isActive || !dialog) return null;

  const canShowInvite =
    dialog.kind === 'invite' && (room.visibility === 'public' || isStaff);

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
};
