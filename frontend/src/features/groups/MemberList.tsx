import React from 'react';
import { UserPlus, Users } from 'lucide-react';
import type { Group, GroupRole } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { PersonLink } from '../../components/ui/person-link';
import { ActionsMenu } from '../chat';
import { BlockTitle } from './parts';
import { PersonAvatar } from './PersonAvatar';
import { groupTools, memberActions, type MemberAction } from './rules';

export type GroupMember = Group['members'][number];

const ACTION_LABELS: Record<MemberAction, string> = {
  makeOwner: 'Make owner',
  makeModerator: 'Make moderator',
  removeModerator: 'Remove as moderator',
  remove: 'Remove from group',
};

const ROLE_NAMES = { owner: 'Owner', moderator: 'Moderator', member: null };

interface MemberListProps {
  group: Group;
  myUserId: string;
  role: GroupRole;
  busyKey: string | null;
  headingRef: React.Ref<HTMLHeadingElement>;
  onAction: (action: MemberAction, member: GroupMember, trigger: HTMLButtonElement | null) => void;
  onInvite: (trigger: HTMLButtonElement) => void;
  onReport?: (member: GroupMember, trigger: HTMLButtonElement | null) => void;
}

export const MemberList: React.FC<MemberListProps> = ({
  group,
  myUserId,
  role,
  busyKey,
  headingRef,
  onAction,
  onInvite,
  onReport,
}) => (
  <Card className="space-y-4">
    <div className="flex min-h-11 items-center justify-between gap-3">
      <BlockTitle icon={Users} ref={headingRef}>
        Members
      </BlockTitle>
      {groupTools(role).canInvite && (
        <Button type="button" variant="secondary" onClick={(event) => onInvite(event.currentTarget)}>
          <UserPlus size={20} aria-hidden="true" />
          Invite
        </Button>
      )}
    </div>
    <ul className="divide-y divide-line">
      {group.members.map((member) => {
        const isMe = member.userId === myUserId;
        const note = [isMe && 'You', ROLE_NAMES[member.role]].filter(Boolean).join(' · ');
        const items = [
          ...memberActions(role, member.role, isMe).map((action) => ({
            id: action,
            label: ACTION_LABELS[action],
            destructive: action === 'remove',
            opensDialog: action !== 'removeModerator',
            onSelect: (trigger: HTMLButtonElement | null) => onAction(action, member, trigger),
          })),
          ...(!isMe
            ? [
                {
                  id: 'report',
                  label: 'Report',
                  opensDialog: true,
                  onSelect: (trigger: HTMLButtonElement | null) => onReport?.(member, trigger),
                },
              ]
            : []),
        ];
        return (
          <li key={member.userId} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
            <PersonAvatar person={member} />
            <div className="min-w-0 flex-1">
              <p className="text-sm">
                <PersonLink userId={member.userId} name={member.displayName} />
              </p>
              {note && <p className="text-xs text-fg-muted">{note}</p>}
            </div>
            <ActionsMenu
              label={`Actions for ${member.displayName}`}
              disabled={busyKey !== null}
              items={items}
            />
          </li>
        );
      })}
    </ul>
  </Card>
);
