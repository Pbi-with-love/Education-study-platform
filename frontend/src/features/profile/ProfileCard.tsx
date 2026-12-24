import React from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';

interface ProfileCardProps {
  displayName: string;
  avatarUrl: string;
  level: number;
  rawRepScore: string | number;
  repScoreNum: number;
  xpForNextLevel: number;
  xpProgress: number;
  headline: string | null | undefined;
  achievementCount: number;
  onEditClick: () => void;
}

const ProfileCard: React.FC<ProfileCardProps> = ({
  displayName,
  avatarUrl,
  level,
  repScoreNum,
  xpForNextLevel,
  xpProgress,
  headline,
  achievementCount,
  onEditClick,
}) => {
  const wholeRep = Math.round(repScoreNum);
  const xpInLevel = Math.round(repScoreNum % xpForNextLevel);

  return (
    <Card className="space-y-6">
      <div className="size-24 rounded-full bg-surface-3 border border-line overflow-hidden mx-auto">
        <img src={avatarUrl} alt={displayName} className="size-full object-cover" />
      </div>

      <div className="text-center space-y-2">
        <h3 className="text-2xl font-display font-bold text-fg break-words">{displayName}</h3>
        {headline && <p className="text-sm text-fg-muted break-words">{headline}</p>}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Badge variant="primary">Level {level}</Badge>
          {wholeRep > 0 && <Badge variant="accent">{wholeRep} XP</Badge>}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs text-fg-muted tabular-nums">
          <span>Next level</span>
          <span>
            {xpInLevel} / {xpForNextLevel} XP to Level {level + 1}
          </span>
        </div>
        <div className="w-full h-2 bg-surface-3 rounded-full overflow-hidden">
          <div className="h-full bg-primary rounded-full" style={{ width: `${xpProgress}%` }} />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center border-t border-line pt-4">
        <div>
          <p className="text-xl font-bold tabular-nums text-fg">{achievementCount}</p>
          <p className="text-xs text-fg-muted">Badges</p>
        </div>
        <div>
          <p className="text-xl font-bold tabular-nums text-fg">{wholeRep}</p>
          <p className="text-xs text-fg-muted">Reputation</p>
        </div>
        <div>
          <p className="text-xl font-bold tabular-nums text-fg">{level}</p>
          <p className="text-xs text-fg-muted">Level</p>
        </div>
      </div>

      <Button type="button" variant="default" onClick={onEditClick} className="w-full">
        Edit Neural Profile
      </Button>
    </Card>
  );
};

export default ProfileCard;
