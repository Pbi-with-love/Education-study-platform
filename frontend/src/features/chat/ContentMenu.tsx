import React from 'react';
import { contentActions, type ContentAction, type ContentRole } from './contentRules';
import { ActionsMenu, type ActionMenuItem } from './ActionsMenu';

interface ContentMenuProps {
  label: string;
  isAuthor: boolean;
  role: ContentRole;
  isWatching?: boolean;
  canReport?: boolean;
  compactOnDesktop?: boolean;
  className?: string;
  onAction: (action: ContentAction, triggerEl: HTMLButtonElement | null) => void;
  onPin?: (triggerEl: HTMLButtonElement | null) => void;
}

export const ContentMenu: React.FC<ContentMenuProps> = ({
  label,
  isAuthor,
  role,
  isWatching,
  canReport = true,
  compactOnDesktop = false,
  className = '',
  onAction,
  onPin,
}) => {
  const actions = contentActions({ isAuthor, role, isWatching }).filter(
    (action) => canReport || action !== 'report',
  );
  const items: ActionMenuItem[] = [
    ...(onPin
      ? [
          {
            id: 'pin',
            label: 'Pin as note',
            opensDialog: true,
            onSelect: (triggerEl: HTMLButtonElement | null) => onPin(triggerEl),
          },
        ]
      : []),
    ...actions.map((action) => ({
      id: action,
      label: action === 'delete' ? 'Delete' : 'Report',
      destructive: action === 'delete',
      opensDialog: true,
      onSelect: (triggerEl: HTMLButtonElement | null) => onAction(action, triggerEl),
    })),
  ];

  return (
    <ActionsMenu
      label={label}
      items={items}
      compactOnDesktop={compactOnDesktop}
      className={className}
    />
  );
};
