import React from 'react';
import { Trophy } from 'lucide-react';
import type { UnlockedAchievement } from '@nexus/contracts';

interface AchievementToastProps {
  achievement: UnlockedAchievement;
}

export const AchievementToast: React.FC<AchievementToastProps> = ({ achievement }) => {
  return (
    <div
      className="glass rounded-[24px] p-4 border border-yellow-500/30 flex items-center gap-4 shadow-2xl max-w-[calc(100vw-2rem)]"
    >
      <div className="w-11 h-11 rounded-2xl bg-yellow-500/15 flex items-center justify-center text-xl shrink-0">
        <Trophy size={20} className="text-yellow-400" />
      </div>
      <div>
        <p className="text-[10px] text-yellow-400 uppercase tracking-wider mb-0.5">Achievement unlocked</p>
        <p className="font-semibold text-sm">{achievement.name}</p>
        <p className="text-xs text-fg-muted">{achievement.description}</p>
      </div>
    </div>
  );
};
