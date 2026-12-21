import React from 'react';
import { Trophy } from 'lucide-react';
import type { UnlockedAchievement } from '../../../types/api';

interface AchievementToastProps {
  achievement: UnlockedAchievement | null;
}

export const AchievementToast: React.FC<AchievementToastProps> = ({ achievement }) => {
  if (!achievement) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-6 right-6 z-50 glass rounded-[24px] p-4 border border-yellow-500/30 flex items-center gap-4 shadow-2xl"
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
