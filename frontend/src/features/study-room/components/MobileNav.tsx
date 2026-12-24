import React from 'react';
import { MessageSquare, Users, Video } from 'lucide-react';
import type { MobileTab } from '../types';

interface MobileNavProps {
  activeTab: MobileTab;
  onSelectMobileTab: (tab: MobileTab) => void;
}

export const MobileNav: React.FC<MobileNavProps> = ({
  activeTab,
  onSelectMobileTab,
}) => {
  const tabClass = (tab: MobileTab) =>
    `flex-1 min-h-11 rounded-xl flex items-center justify-center gap-2 text-sm font-bold ${
      activeTab === tab
        ? 'bg-surface-3 text-fg hover:bg-surface-3-hover active:bg-surface-3-active'
        : 'text-fg-muted hover:bg-surface-2 hover:text-fg active:bg-surface-1'
    }`;

  return (
    <nav
      aria-label="Study room views"
      className="lg:hidden shrink-0 bg-surface-1 border-b border-line px-4 py-1 flex items-center gap-2"
    >
      <button
        type="button"
        aria-pressed={activeTab === 'people'}
        onClick={() => onSelectMobileTab('people')}
        className={tabClass('people')}
      >
        <Users size={16} aria-hidden="true" />
        People
      </button>
      <button
        type="button"
        aria-pressed={activeTab === 'video'}
        onClick={() => onSelectMobileTab('video')}
        className={tabClass('video')}
      >
        <Video size={16} aria-hidden="true" />
        Video
      </button>
      <button
        type="button"
        aria-pressed={activeTab === 'chat'}
        onClick={() => onSelectMobileTab('chat')}
        className={tabClass('chat')}
      >
        <MessageSquare size={16} aria-hidden="true" />
        Chat
      </button>
    </nav>
  );
};
