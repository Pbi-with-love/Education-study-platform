import React from 'react';
import { Button } from '../../components/ui/button';
import { NOTIFICATION_ICON_MAP } from './NotificationRow';
import type { NotificationIconName } from './texts';

interface NotificationToastProps {
  icon: NotificationIconName;
  text: string;
  onOpen?: () => void;
}

export const NotificationToast: React.FC<NotificationToastProps> = ({ icon, text, onOpen }) => {
  const Icon = NOTIFICATION_ICON_MAP[icon];

  return (
    <div className="bg-surface-1 border border-line rounded-2xl p-4 flex items-center gap-3 max-w-[360px]">
      <Icon size={20} aria-hidden="true" className="shrink-0 text-primary" />
      <p className="text-sm text-fg break-words flex-1 min-w-0">{text}</p>
      {onOpen && (
        <Button type="button" variant="soft" onClick={onOpen} className="shrink-0">
          Open
        </Button>
      )}
    </div>
  );
};
