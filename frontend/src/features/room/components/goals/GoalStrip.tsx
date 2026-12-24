import React from 'react';
import { Target } from 'lucide-react';
import { Button } from '../../../../components/ui/button';

interface GoalStripProps {
  onSetGoals: () => void;
  onDismiss: () => void;
}

export const GoalStrip: React.FC<GoalStripProps> = ({ onSetGoals, onDismiss }) => {
  return (
    <div className="bg-surface-1 border border-line rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <Target size={18} className="text-accent shrink-0" aria-hidden="true" />
        <p className="text-sm font-bold text-fg">
          What do you want to get done in this session?
        </p>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <Button type="button" variant="soft" onClick={onSetGoals}>
          Set goals
        </Button>
        <Button type="button" variant="ghost" onClick={onDismiss}>
          Not now
        </Button>
      </div>
    </div>
  );
};
