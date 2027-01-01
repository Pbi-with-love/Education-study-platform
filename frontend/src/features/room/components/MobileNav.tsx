import React from 'react';
import { HelpCircle, MessageSquare, Users, Video } from 'lucide-react';
import type { MobileTab } from '../types';

interface MobileNavProps {
  activeTab: MobileTab;
  onSelectMobileTab: (tab: MobileTab) => void;
  questionOpenCount?: number;
  unreadChat?: boolean;
}

export const MobileNav: React.FC<MobileNavProps> = ({
  activeTab,
  onSelectMobileTab,
  questionOpenCount = 0,
  unreadChat = false,
}) => {
  const tabClass = (tab: MobileTab) =>
    `flex-1 min-w-0 min-h-11 rounded-xl px-1 py-1 flex flex-col items-center justify-center gap-1 text-xs font-bold ${
      activeTab === tab
        ? 'bg-surface-3 text-fg hover:bg-surface-3-hover active:bg-surface-3-active'
        : 'text-fg-muted hover:bg-surface-2 hover:text-fg active:bg-surface-1'
    }`;

  return (
    <nav
      aria-label="Study room views"
      className="lg:hidden shrink-0 bg-surface-1 border-b border-line px-2 py-1 flex items-center gap-1"
    >
      <button
        type="button"
        aria-pressed={activeTab === 'people'}
        onClick={() => onSelectMobileTab('people')}
        className={tabClass('people')}
      >
        <Users size={16} aria-hidden="true" />
        <span>People</span>
      </button>
      <button
        type="button"
        aria-pressed={activeTab === 'video'}
        data-view="video"
        onClick={() => onSelectMobileTab('video')}
        className={tabClass('video')}
      >
        <Video size={16} aria-hidden="true" />
        <span>Video</span>
      </button>
      <button
        type="button"
        aria-pressed={activeTab === 'chat'}
        onClick={() => onSelectMobileTab('chat')}
        className={tabClass('chat')}
      >
        <MessageSquare size={16} aria-hidden="true" />
        <span>Chat</span>
        {unreadChat && (
          <>
            <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
            <span className="sr-only">, unread messages</span>
          </>
        )}
      </button>
      <button
        type="button"
        aria-pressed={activeTab === 'questions'}
        onClick={() => onSelectMobileTab('questions')}
        className={tabClass('questions')}
      >
        <span className="inline-flex items-center gap-1">
          <HelpCircle size={16} aria-hidden="true" />
          {questionOpenCount > 0 && (
            <span className="tabular-nums">{questionOpenCount}</span>
          )}
        </span>
        <span>Questions</span>
      </button>
    </nav>
  );
};
