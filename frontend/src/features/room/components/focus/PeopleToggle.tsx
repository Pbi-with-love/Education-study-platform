import React from 'react';
import { PanelLeftClose, Users } from 'lucide-react';

interface PeopleToggleProps {
  visibleCount: number;
  panelId: string;
  onExpand: () => void;
  buttonRef?: React.Ref<HTMLButtonElement>;
}

/** The folded left column, lg and up. Phones use MobileNav instead. */
export const PeopleToggle: React.FC<PeopleToggleProps> = ({
  visibleCount,
  panelId,
  onExpand,
  buttonRef,
}) => (
  <div
    role="group"
    aria-label="People sidebar"
    className="hidden lg:flex flex-col items-center gap-2 py-3 px-2 bg-surface-1 border-r border-line"
  >
    <button
      ref={buttonRef}
      type="button"
      aria-expanded="false"
      aria-controls={panelId}
      aria-label="Show people"
      title="Show people"
      onClick={onExpand}
      className="w-full min-h-14 rounded-xl flex flex-col items-center justify-center gap-1 px-1 py-2 text-xs font-bold text-fg-muted hover:bg-surface-2-hover hover:text-fg active:bg-surface-1"
    >
      <Users size={20} aria-hidden="true" />
      <span>People</span>
    </button>
    <span className="text-xs font-bold tabular-nums text-fg-muted">
      {visibleCount}
    </span>
  </div>
);

interface PeopleCollapseButtonProps {
  panelId: string;
  onCollapse: () => void;
  buttonRef?: React.Ref<HTMLButtonElement>;
}

/** Desktop-only collapse trigger in the ParticipantsSidebar header. */
export const PeopleCollapseButton: React.FC<PeopleCollapseButtonProps> = ({
  panelId,
  onCollapse,
  buttonRef,
}) => (
  <button
    ref={buttonRef}
    type="button"
    aria-expanded="true"
    aria-controls={panelId}
    aria-label="Hide people"
    title="Hide people"
    onClick={onCollapse}
    className="hidden lg:inline-flex shrink-0 size-11 items-center justify-center rounded-xl text-fg-muted hover:bg-surface-2-hover hover:text-fg active:bg-surface-1"
  >
    <PanelLeftClose size={20} aria-hidden="true" />
  </button>
);
