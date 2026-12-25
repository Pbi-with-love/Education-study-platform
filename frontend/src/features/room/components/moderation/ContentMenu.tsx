import React from 'react';
import { contentActions, type ContentAction, type Role } from '../../state/moderation';
import { useLoggedVisit } from '../../state/RoomProvider';
import { ActionsMenu, type ActionMenuItem } from './ActionsMenu';

interface ContentMenuProps {
  label: string;
  isAuthor: boolean;
  role: Role;
  isWatching: boolean;
  compactOnDesktop?: boolean;
  className?: string;
  onAction: (action: ContentAction, triggerEl: HTMLButtonElement | null) => void;
}

export const ContentMenu: React.FC<ContentMenuProps> = ({
  label,
  isAuthor,
  role,
  isWatching,
  compactOnDesktop = false,
  className = '',
  onAction,
}) => {
  const isLoggedVisit = useLoggedVisit();
  // The server refuses a report from a logged visit.
  const actions = contentActions({ isAuthor, role, isWatching }).filter(
    (action) => !(isLoggedVisit && action === 'report'),
  );
  const items: ActionMenuItem[] = actions.map((action) => ({
    id: action,
    label: action === 'delete' ? 'Delete' : 'Report',
    destructive: action === 'delete',
    opensDialog: true,
    onSelect: (triggerEl) => onAction(action, triggerEl),
  }));

  return (
    <ActionsMenu
      label={label}
      items={items}
      compactOnDesktop={compactOnDesktop}
      className={className}
    />
  );
};
