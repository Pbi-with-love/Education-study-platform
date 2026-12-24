import React from 'react';
import { Trophy } from 'lucide-react';
import type { UserAchievement } from '@nexus/contracts';
import { RARITY_BADGE, RARITY_COLORS } from './constants';

interface AchievementsSectionProps {
  achievements: UserAchievement[];
}

const AchievementsSection: React.FC<AchievementsSectionProps> = ({ achievements }) => (
  <section>
    <h3 className="text-xl md:text-2xl font-display font-bold mb-6">Achievements</h3>
    {achievements.length === 0 ? (
      <p className="text-fg-muted text-sm">No achievements yet. Join a study room to earn your first badge!</p>
    ) : (
      <div className="flex flex-wrap gap-3 md:gap-4">
        {achievements.map((badge, i) => {
          const rarityClass = RARITY_COLORS[badge.rarity] || RARITY_COLORS.common;
          const badgeClass = RARITY_BADGE[badge.rarity] || RARITY_BADGE.common;
          return (
            <div
              key={i}
              className={`glass rounded-xl md:rounded-2xl px-3 md:px-4 py-2 md:py-3 border ${rarityClass}`}
              title={badge.description}
            >
              <div className="flex items-center gap-2 md:gap-3">
                <Trophy size={16} className="shrink-0" />
                <div>
                  <span className="text-xs md:text-sm font-medium block">{badge.name}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${badgeClass}`}>
                    {badge.rarity}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    )}
  </section>
);

export default AchievementsSection;
