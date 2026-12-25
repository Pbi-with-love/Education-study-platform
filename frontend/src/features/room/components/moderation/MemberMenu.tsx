import React from 'react';
import { useNavigate } from 'react-router';
import { memberActions, type MemberAction, type Role } from '../../state/moderation';
import { useLoggedVisit } from '../../state/RoomProvider';
import { ActionsMenu, type ActionMenuItem } from '../../../chat';

interface MemberMenuProps {
  myUserId: string;
  myRole: Role;
  target: { userId: string; name: string; role: Role };
  disabled?: boolean;
  onAction: (action: MemberAction, triggerEl: HTMLButtonElement | null) => void;
}

const ACTION_META: Record<
  MemberAction,
  { label: string; destructive?: boolean; opensDialog?: boolean }
> = {
  promote: { label: 'Make moderator' },
  demote: { label: 'Remove as moderator' },
  kick: { label: 'Remove from room', destructive: true, opensDialog: true },
  ban: { label: 'Ban', destructive: true, opensDialog: true },
  report: { label: 'Report', opensDialog: true },
};

export const MemberMenu: React.FC<MemberMenuProps> = ({
  myUserId,
  myRole,
  target,
  disabled = false,
  onAction,
}) => {
  const isLoggedVisit = useLoggedVisit();
  const navigate = useNavigate();
  // The server refuses a report from a logged visit.
  const actions = memberActions(
    { userId: myUserId, role: myRole },
    { userId: target.userId, role: target.role },
  ).filter((action) => !(isLoggedVisit && action === 'report'));

  // Looking at a page does not end the stay: the room stays mounted.
  const viewPage: ActionMenuItem[] =
    target.userId === myUserId
      ? []
      : [
          {
            id: 'view',
            label: 'View page',
            onSelect: () => void navigate(`/people/${encodeURIComponent(target.userId)}`),
          },
        ];

  const items: ActionMenuItem[] = actions.map((action) => ({
    id: action,
    label: ACTION_META[action].label,
    destructive: ACTION_META[action].destructive,
    opensDialog: ACTION_META[action].opensDialog,
    onSelect: (triggerEl) => onAction(action, triggerEl),
  }));

  return <ActionsMenu label={`Actions for ${target.name}`} items={[...items, ...viewPage]} disabled={disabled} />;
};
