import React from 'react';
import { Trophy } from 'lucide-react';
import type { UserAchievement } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { getRarityBadgeVariant } from './constants';

interface AchievementsSectionProps {
  achievements: UserAchievement[];
}

const AchievementsSection: React.FC<AchievementsSectionProps> = ({ achievements }) => (
  <section>
    <Card className="space-y-4">
      <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
        <Trophy className="text-accent shrink-0" size={20} />
        Achievements
      </h3>
      {achievements.length === 0 ? (
        <p className="text-sm text-fg-muted">
          No achievements yet. Join a study room to earn your first badge!
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
          {achievements.map((badge, i) => (
            <div
              key={badge.code || i}
              data-slot="achievement-tile"
              title={badge.description}
              className="rounded-xl bg-surface-2 p-4 flex flex-col justify-between gap-3 h-full"
            >
              <div className="flex items-start gap-2 min-w-0">
                <Trophy size={16} className="text-fg-muted shrink-0 mt-1" aria-hidden="true" />
                <span className="text-base font-bold text-fg break-words min-w-0">{badge.name}</span>
              </div>
              <Badge variant={getRarityBadgeVariant(badge.rarity)}>{badge.rarity}</Badge>
            </div>
          ))}
        </div>
      )}
    </Card>
  </section>
);

export default AchievementsSection;
