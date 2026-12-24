import React from 'react';
import { Trophy } from 'lucide-react';
import type { UserAchievement } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { getRarityBadgeVariant } from './constants';

interface AchievementsSectionProps {
  achievements: readonly UserAchievement[] | null;
}

const LOADING_PLACEHOLDERS = ['first', 'second', 'third'];

function formatEarnedDate(earnedAt?: string | null): string | null {
  if (!earnedAt) return null;
  const parsed = new Date(earnedAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return `Earned ${new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(parsed)}`;
}

const AchievementsSection: React.FC<AchievementsSectionProps> = ({ achievements }) => (
  <section>
    <Card className="space-y-4">
      <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
        <Trophy className="text-accent shrink-0" size={20} aria-hidden="true" />
        Achievements
      </h3>
      {achievements === null ? (
        <div aria-hidden="true" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {LOADING_PLACEHOLDERS.map((key) => (
            <div key={key} className="h-24 rounded-xl bg-surface-3" />
          ))}
        </div>
      ) : achievements.length === 0 ? (
        <p className="text-sm text-fg-muted max-w-prose">
          No achievements yet. You earn the first one by joining a room.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
          {achievements.map((badge, i) => {
            const earnedLabel = formatEarnedDate(badge.earned_at);
            return (
              <div
                key={badge.code || i}
                data-slot="achievement-tile"
                className="rounded-xl bg-surface-2 p-4 flex flex-col justify-between gap-3 h-full"
              >
                <div className="space-y-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <Trophy size={16} className="text-fg-muted shrink-0 mt-1" aria-hidden="true" />
                    <span className="text-base font-bold text-fg break-words min-w-0">
                      {badge.name}
                    </span>
                  </div>
                  <p className="text-sm text-fg-muted break-words">{badge.description}</p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant={getRarityBadgeVariant(badge.rarity)}>{badge.rarity}</Badge>
                  {earnedLabel && <span className="text-xs text-fg-subtle">{earnedLabel}</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  </section>
);

export default AchievementsSection;
