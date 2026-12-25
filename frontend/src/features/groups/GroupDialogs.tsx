import React, { useRef } from 'react';
import type { Group } from '@nexus/contracts';
import { ConfirmDialog, type ConfirmResult } from '../../components/ui/confirm-dialog';
import { leaveResult, myRole, type GroupDialog } from './rules';

interface Words {
  title: string;
  text: string;
  confirmLabel: string;
  busyLabel: string;
  destructive: boolean;
}

/** What each question says. `null`: this dialog is not a question. */
function words(dialog: GroupDialog, group: Group, myUserId: string): Words | null {
  if (dialog.kind === 'edit' || dialog.kind === 'invite') return null;
  if (dialog.kind === 'withdrawLink') {
    return {
      title: 'Withdraw this link?',
      text: 'Nobody can join with it any more. Members stay.',
      confirmLabel: 'Withdraw',
      busyLabel: 'Withdrawing...',
      destructive: true,
    };
  }
  if (dialog.kind === 'leave') {
    const variant = dialog.variant ?? leaveResult(myRole(group, myUserId), group.members.length);
    if (variant === 'choose-owner') {
      return {
        title: 'Choose a new owner first.',
        text: 'Make someone else the owner in the list of members. Then you can leave.',
        confirmLabel: 'Go to members',
        busyLabel: 'Go to members',
        destructive: false,
      };
    }
    const last = variant === 'delete';
    return {
      title: last ? `Leave and delete ${group.name}?` : `Leave ${group.name}?`,
      text: last
        ? 'You are the last member. Leaving deletes the group and its chat. Your study minutes stay.'
        : 'To come back you need a new invite.',
      confirmLabel: last ? 'Leave and delete' : 'Leave group',
      busyLabel: 'Leaving...',
      destructive: true,
    };
  }
  const name = group.members.find((m) => m.userId === dialog.userId)?.displayName ?? 'this person';
  if (dialog.kind === 'makeOwner') {
    return {
      title: `Make ${name} the owner?`,
      text: 'You stay in the group as an ordinary member.',
      confirmLabel: 'Make owner',
      busyLabel: 'Saving...',
      destructive: false,
    };
  }
  if (dialog.kind === 'makeModerator') {
    return {
      title: `Make ${name} a moderator?`,
      text: "They can invite people, remove members, delete messages and read reports in this group. In the group's room they have no extra rights.",
      confirmLabel: 'Make moderator',
      busyLabel: 'Saving...',
      destructive: false,
    };
  }
  return {
    title: `Remove ${name} from the group?`,
    text: 'They leave the group and its room at once. The invite link stops working.',
    confirmLabel: 'Remove from group',
    busyLabel: 'Removing...',
    destructive: true,
  };
}

interface GroupDialogsProps {
  dialog: GroupDialog | null;
  group: Group;
  myUserId: string;
  onConfirm: (dialog: GroupDialog) => Promise<ConfirmResult>;
  onClose: (dialog: GroupDialog) => void;
  onAfterCloseFocus: () => void;
}

export const GroupDialogs: React.FC<GroupDialogsProps> = ({
  dialog,
  group,
  myUserId,
  onConfirm,
  onClose,
  onAfterCloseFocus,
}) => {
  const current = dialog ? words(dialog, group, myUserId) : null;
  // The last question stays on screen while the dialog fades out.
  const last = useRef<{ dialog: GroupDialog; words: Words } | null>(null);
  if (dialog && current) last.current = { dialog, words: current };
  const shown = last.current;

  return (
    <ConfirmDialog
      open={current !== null}
      title={shown?.words.title ?? ''}
      text={shown?.words.text}
      confirmLabel={shown?.words.confirmLabel ?? ''}
      busyLabel={shown?.words.busyLabel ?? ''}
      destructive={shown?.words.destructive}
      onConfirm={() => (shown ? onConfirm(shown.dialog) : Promise.resolve({ ok: true }))}
      onClose={() => shown && onClose(shown.dialog)}
      onAfterCloseFocus={onAfterCloseFocus}
    />
  );
};
