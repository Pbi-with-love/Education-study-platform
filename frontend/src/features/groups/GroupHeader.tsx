import React from 'react';
import type { Group, GroupRole, GroupStreakResponse } from '@nexus/contracts';
import { ActionsMenu } from '../chat';
import { GroupLogo } from './GroupLogo';
import { groupTools } from './rules';
import { StreakLine } from './StreakLine';

interface GroupHeaderProps {
  group: Group;
  role: GroupRole;
  streak: GroupStreakResponse['streak'] | undefined;
  streakFailed: boolean;
  onRetryStreak: () => void;
  onEdit: (trigger: HTMLButtonElement | null) => void;
  onLeave: (trigger: HTMLButtonElement | null) => void;
  compact?: boolean;
}

export const GroupHeader: React.FC<GroupHeaderProps> = ({
  group,
  role,
  streak,
  streakFailed,
  onRetryStreak,
  onEdit,
  onLeave,
  compact = false,
}) => (
  <header
    className={`${
      compact ? 'mb-3' : 'mb-6 md:mb-8'
    } grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1`}
  >
    <div className={compact ? '' : 'row-span-2'}>
      {/* The wrappers hide one of the two: the logo sets its own display. */}
      <span className="block sm:hidden">
        <GroupLogo icon={group.icon} color={group.color} size="md" />
      </span>
      <span className="hidden sm:block">
        <GroupLogo icon={group.icon} color={group.color} size="lg" />
      </span>
    </div>
    <h2
      className={`col-start-2 break-words font-display font-bold text-fg ${
        compact ? 'text-xl truncate' : 'text-2xl md:text-3xl'
      }`}
    >
      {group.name}
    </h2>
    <div className="col-start-3 row-start-1">
      <ActionsMenu
        label="Group menu"
        items={[
          ...(groupTools(role).canEdit
            ? [{ id: 'edit', label: 'Edit group', opensDialog: true, onSelect: onEdit }]
            : []),
          { id: 'leave', label: 'Leave group', opensDialog: true, destructive: true, onSelect: onLeave },
        ]}
      />
    </div>
    {!compact && (
      <StreakLine
        memberLine={`${group.members.length} of ${group.maxMembers} members`}
        timeZone={group.timeZone}
        streak={streak}
        failed={streakFailed}
        onRetry={onRetryStreak}
      />
    )}
  </header>
);
