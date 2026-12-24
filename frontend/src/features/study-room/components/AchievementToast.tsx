import React from 'react';
import { Trophy } from 'lucide-react';
import type { UnlockedAchievement } from '@nexus/contracts';

interface AchievementToastProps {
  achievement: UnlockedAchievement;
}

export const AchievementToast: React.FC<AchievementToastProps> = ({ achievement }) => {
  return (
    <div className="bg-surface-1 border border-line rounded-2xl p-4 flex items-center gap-3 max-w-[360px]">
      <Trophy size={20} className="text-warning shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-xs text-warning">Achievement unlocked</p>
        <p className="text-sm font-bold text-fg">{achievement.name}</p>
        <p className="text-xs text-fg-muted">{achievement.description}</p>
      </div>
    </div>
  );
};
