import React from 'react';
import { contentActions, type ContentAction, type ContentRole } from './contentRules';
import { ActionsMenu, type ActionMenuItem } from './ActionsMenu';

interface ContentMenuProps {
  label: string;
  isAuthor: boolean;
  role: ContentRole;
  isWatching?: boolean;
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
  const actions = contentActions({ isAuthor, role, isWatching });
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
