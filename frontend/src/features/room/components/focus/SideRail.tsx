import React from 'react';
import { CircleHelp, MessageSquare } from 'lucide-react';

type RailTab = 'chat' | 'questions';

interface SideRailProps {
  openQuestionCount: number;
  unreadChat?: boolean;
  panelId: string;
  onOpen: (tab: RailTab) => void;
  buttonRef: (tab: RailTab, element: HTMLButtonElement | null) => void;
}

const ITEMS = [
  { tab: 'chat', label: 'Chat', Icon: MessageSquare },
  { tab: 'questions', label: 'Questions', Icon: CircleHelp },
] as const;

/** The folded right column, lg and up. Phones use MobileNav instead. */
export const SideRail: React.FC<SideRailProps> = ({
  openQuestionCount,
  unreadChat,
  panelId,
  onOpen,
  buttonRef,
}) => (
  <div
    role="group"
    aria-label="Chat and questions"
    className="hidden lg:flex flex-col items-center gap-2 py-3 px-2 bg-surface-1 border-l border-line"
  >
    {ITEMS.map(({ tab, label, Icon }) => (
      <button
        key={tab}
        ref={(element) => buttonRef(tab, element)}
        type="button"
        aria-expanded="false"
        aria-controls={panelId}
        onClick={() => onOpen(tab)}
        className="w-full min-h-14 rounded-xl flex flex-col items-center justify-center gap-1 text-xs font-bold text-fg-muted hover:bg-surface-2-hover hover:text-fg active:bg-surface-1"
      >
        <Icon size={20} aria-hidden="true" />
        <span>{label}</span>
        {tab === 'chat' && unreadChat && (
          <>
            <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
            <span className="sr-only">, unread messages</span>
          </>
        )}
        {tab === 'questions' && openQuestionCount > 0 && (
          <span className="tabular-nums text-primary">{openQuestionCount}</span>
        )}
      </button>
    ))}
  </div>
);
