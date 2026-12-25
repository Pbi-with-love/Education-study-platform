import React from 'react';
import { useNavigate } from 'react-router';
import type { Question, Room } from '@nexus/contracts';
import type { useRoomAccess } from '../hooks/useRoomAccess';
import type { Role } from '../state/moderation';
import type { CommandResult } from '../state/RoomProvider';
import type { RoomMessage } from '../state/roomReducer';
import type { RoomParticipant } from '../types';
import { InviteDialog } from './access/InviteDialog';
import { ConfirmDialog } from '../../../components/ui/confirm-dialog';
import { ManageRoomDialog } from './moderation/ManageRoomDialog';
import { ReportDialog, type ReportTarget } from '../../chat';
import { PinDialog, usePinNote, type PinTarget } from '../../notes';

export type RoomDialogState =
  | { kind: 'invite' }
  | { kind: 'manage' }
  | {
      kind: 'confirm';
      action: 'kick' | 'ban';
      target: { userId: string; name: string; role: Role };
    }
  | { kind: 'confirm_delete_message'; messageId: string }
  | { kind: 'confirm_delete_question'; questionId: string }
  | { kind: 'report'; target: ReportTarget }
  | { kind: 'pin'; target: PinTarget }
  | null;

interface RoomDialogsProps {
  isActive: boolean;
  room: Room;
  myUserId: string;
  myRole: Role;
  isLurking: boolean;
  isStaff: boolean;
  participants: RoomParticipant[];
  messages: RoomMessage[];
  questions: Question[];
  askedIds: string[];
  dialog: RoomDialogState;
  roomGroup?: { id: string; name: string } | null;
  access: ReturnType<typeof useRoomAccess>;
  onDeleteMessage: (messageId: string) => Promise<CommandResult>;
  onDeleteQuestion: (questionId: string) => Promise<CommandResult>;
  onClose: () => void;
  onRestoreFocus?: () => void;
}

export const RoomDialogs: React.FC<RoomDialogsProps> = ({
  isActive,
  room,
  myUserId,
  myRole,
  isLurking,
  isStaff,
  participants,
  messages,
  questions,
  askedIds,
  dialog,
  roomGroup = null,
  access,
  onDeleteMessage,
  onDeleteQuestion,
  onClose,
  onRestoreFocus,
}) => {
  const navigate = useNavigate();
  const submitPin = usePinNote();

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
        onAfterCloseFocus={onRestoreFocus}
      />
    );
  }

  if (dialog.kind === 'manage') {
    return (
      <ManageRoomDialog
        open={isStaff}
        room={room}
        myUserId={myUserId}
        myRole={myRole}
        isLurking={isLurking}
        participants={participants}
        messages={messages}
        questions={questions}
        askedIds={askedIds}
        access={access}
        onDeleteMessage={onDeleteMessage}
        onDeleteQuestion={onDeleteQuestion}
        onClose={onClose}
        onAfterCloseFocus={onRestoreFocus}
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

  if (dialog.kind === 'confirm_delete_message') {
    return (
      <ConfirmDialog
        open
        title="Delete this message for everyone?"
        confirmLabel="Delete"
        busyLabel="Deleting..."
        destructive
        onConfirm={() => onDeleteMessage(dialog.messageId)}
        onClose={onClose}
        onAfterCloseFocus={onRestoreFocus}
      />
    );
  }

  if (dialog.kind === 'confirm_delete_question') {
    return (
      <ConfirmDialog
        open
        title="Delete this question for everyone?"
        text="Its votes go too. Its answers stay in the chat."
        confirmLabel="Delete"
        busyLabel="Deleting..."
        destructive
        onConfirm={() => onDeleteQuestion(dialog.questionId)}
        onClose={onClose}
        onAfterCloseFocus={onRestoreFocus}
      />
    );
  }

  if (dialog.kind === 'report') {
    return (
      <ReportDialog
        open
        roomId={room.id}
        target={dialog.target}
        onSubmit={access.submitReport}
        onClose={onClose}
        onAfterCloseFocus={onRestoreFocus}
      />
    );
  }

  if (dialog.kind === 'pin') {
    return (
      <PinDialog
        open
        target={dialog.target}
        group={roomGroup}
        onSubmit={submitPin}
        onOpenNotes={() => void navigate('/notes')}
        onClose={onClose}
        onAfterCloseFocus={onRestoreFocus}
      />
    );
  }

  return null;
};
