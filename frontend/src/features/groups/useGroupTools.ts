import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { CreateGroupPayload, Group } from '@nexus/contracts';
import type { ConfirmResult } from '../../components/ui/confirm-dialog';
import {
  createGroupLink,
  deleteGroupInvitation,
  leaveGroup,
  removeGroupMember,
  sendGroupInvitation,
  setGroupOwner,
  setGroupRole,
  updateGroup,
  withdrawGroupLink,
} from '../../services/groupService';
import {
  dialogAllowed,
  leaveResult,
  myRole,
  type GroupDialog,
  type LeaveResult,
  type MemberAction,
} from './rules';
import { groupErrorText, invitationErrorText } from './texts';
import { useGroupCommands } from './useGroupCommands';

// Refusals that mean my rights, or the person, changed under my hands.
const RIGHTS = new Set(['NOT_OWNER', 'NOT_MODERATOR', 'INVALID_TARGET', 'MEMBER_NOT_FOUND']);

const NOTICES = {
  role: 'Your role in this group has changed.',
  gone: 'This person is no longer in the group.',
  changed: 'The group has changed.',
};

type Member = Group['members'][number];

export function useGroupTools(
  group: Group,
  myUserId: string,
  leavingRef: React.RefObject<boolean>,
  onLeft: () => void,
) {
  const commands = useGroupCommands();
  const [dialog, setDialog] = useState<GroupDialog | null>(null);
  const [notice, setNotice] = useState('');
  const [status, setStatus] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const membersRef = useRef<HTMLHeadingElement | null>(null);
  const linkButtonRef = useRef<HTMLButtonElement | null>(null);

  // A right that goes while its dialog is open closes it. Not while a command runs: my own
  // change can arrive before its answer, and the dialog closes on that answer.
  const { busyKey } = commands;
  useEffect(() => {
    if (!dialog || busyKey) return;
    const allowed = dialogAllowed(dialog, group, myUserId);
    if (allowed === 'yes') return;
    setDialog(null);
    setNotice(NOTICES[allowed]);
  }, [busyKey, dialog, group, myUserId]);

  async function command<T>(key: string, call: () => Promise<T>, describe = groupErrorText) {
    setNotice('');
    setStatus('');
    const result = await commands.run(key, call, describe);
    if (result.ok === false && result.code && RIGHTS.has(result.code)) {
      // In a dialog the text would vanish with it, so it goes on the page.
      setDialog(null);
      setNotice(result.message);
      return { ok: false as const, message: '' };
    }
    return result;
  }

  async function done(
    key: string,
    call: () => Promise<unknown>,
    text: string,
  ): Promise<ConfirmResult> {
    const result = await command(key, call);
    if (result.ok === false) return result;
    // Closed in the same turn as the command ends, before the new rights are judged.
    setDialog(key === 'withdrawLink' ? { kind: 'invite' } : null);
    setStatus(text);
    return { ok: true };
  }

  function open(next: GroupDialog, trigger: HTMLButtonElement | null) {
    triggerRef.current = trigger;
    setNotice('');
    setStatus('');
    setDialog(
      next.kind === 'leave'
        ? { ...next, variant: leaveResult(myRole(group, myUserId), group.members.length) }
        : next,
    );
  }

  /** Back to what opened the dialog; if that is gone or unusable, to the list of members. */
  function returnFocus() {
    const trigger = triggerRef.current;
    if (trigger?.isConnected && !trigger.disabled) trigger.focus();
    else membersRef.current?.focus();
  }

  function act(action: MemberAction, member: Member, trigger: HTMLButtonElement | null) {
    if (action === 'removeModerator') {
      void command(action, () => setGroupRole(group.id, member.userId, 'member')).then((result) => {
        if (result.ok) setStatus(`${member.displayName} is no longer a moderator.`);
        else if (result.message) setNotice(result.message);
      });
      return;
    }
    open({ kind: action, userId: member.userId }, trigger);
  }

  async function leave(variant?: LeaveResult): Promise<ConfirmResult> {
    if (variant === 'choose-owner') {
      triggerRef.current = null;
      return { ok: true };
    }
    const result = await command('leave', async () => {
      // My own leaving must not read as being removed, even if the event beats the answer.
      leavingRef.current = true;
      try {
        await leaveGroup(group.id);
      } catch (error) {
        leavingRef.current = false;
        throw error;
      }
      // Away before the reload, so the page of a group I left is never drawn.
      toast(`You left ${group.name}.`);
      onLeft();
    });
    if (result.ok) return { ok: true };
    if (result.code !== 'OWNER_MUST_HAND_OVER') return result;
    // The group gained a member meanwhile: the answer to my click says what to do instead.
    setDialog({ kind: 'leave', variant: 'choose-owner' });
    return { ok: false, message: '' };
  }

  async function confirm(current: GroupDialog): Promise<ConfirmResult> {
    if (current.kind === 'leave') return leave(current.variant);
    if (current.kind === 'withdrawLink') {
      return done(current.kind, () => withdrawGroupLink(group.id), 'Link withdrawn.');
    }
    if (current.kind === 'edit' || current.kind === 'invite') return { ok: true };
    const member = group.members.find((m) => m.userId === current.userId);
    const name = member?.displayName ?? 'This person';
    if (current.kind === 'makeOwner') {
      return done(current.kind, () => setGroupOwner(group.id, current.userId), `${name} is now the owner.`);
    }
    if (current.kind === 'makeModerator') {
      return done(
        current.kind,
        () => setGroupRole(group.id, current.userId, 'moderator'),
        `${name} is now a moderator.`,
      );
    }
    return done(current.kind, () => removeGroupMember(group.id, current.userId), `${name} was removed.`);
  }

  async function save(changes: Partial<CreateGroupPayload>) {
    if (Object.keys(changes).length === 0) {
      setDialog(null);
      return { ok: true as const };
    }
    const result = await command('save', () => updateGroup(group.id, changes));
    if (result.ok) {
      setStatus('Saved.');
      setDialog(null);
    }
    return result;
  }

  const createLink = () => command('create-link', () => createGroupLink(group.id));

  async function invite(username: string) {
    const result = await command(
      'invite',
      () => sendGroupInvitation(group.id, username),
      invitationErrorText,
    );
    if (result.ok) setStatus(`Invitation sent to ${username}.`);
    return result;
  }

  async function takeBack(userId: string) {
    const result = await command(`take-back:${userId}`, () => deleteGroupInvitation(group.id, userId));
    if (result.ok) setStatus('Invitation taken back.');
    return result;
  }

  return {
    busyKey,
    run: commands.run,
    mounted: commands.mounted,
    dialog,
    setDialog,
    notice,
    status,
    membersRef,
    linkButtonRef,
    open,
    act,
    returnFocus,
    confirm,
    save,
    createLink,
    invite,
    takeBack,
  };
}
