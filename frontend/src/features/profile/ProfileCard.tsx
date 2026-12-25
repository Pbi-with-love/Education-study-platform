import React from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';

export interface ProfileStat {
  state: 'loading' | 'failed' | 'ready';
  value?: string;
}

interface ProfileCardProps {
  displayName: string;
  avatarUrl: string;
  headline?: string | null;
  bio?: string | null;
  streak: ProfileStat;
  studyTime: ProfileStat;
  achievements: ProfileStat;
  onRetryMetrics?: () => void;
  isRetryingMetrics?: boolean;
  onEditClick?: () => void;
  onSettingsClick?: () => void;
  onAdminClick?: () => void;
}

const ProfileCard: React.FC<ProfileCardProps> = ({
  displayName,
  avatarUrl,
  headline,
  bio,
  streak,
  studyTime,
  achievements,
  onRetryMetrics,
  isRetryingMetrics = false,
  onEditClick,
  onSettingsClick,
  onAdminClick,
}) => {
  const stats = [
    { label: 'Streak', stat: streak },
    { label: 'Study time', stat: studyTime },
    { label: 'Achievements', stat: achievements },
  ];

  return (
    <Card className="space-y-6">
      <div className="size-24 rounded-full bg-surface-3 border border-line overflow-hidden mx-auto">
        <img src={avatarUrl} alt={displayName} className="size-full object-cover" />
      </div>

      <div className="text-center space-y-2">
        <h3 className="text-2xl font-display font-bold text-fg break-words">{displayName}</h3>
        {headline && <p className="text-sm text-fg-muted break-words">{headline}</p>}
        {bio && <p className="text-sm text-fg-muted break-words whitespace-pre-line">{bio}</p>}
      </div>

      <div className="grid grid-cols-3 gap-2 text-center border-t border-line pt-4">
        {stats.map(({ label, stat }) => (
          <div key={label} className="space-y-1">
            {stat.state === 'loading' && (
              <div aria-hidden="true" className="h-6 w-12 mx-auto rounded-full bg-surface-3" />
            )}
            {stat.state === 'failed' && <p className="text-xs text-fg-muted">Not loaded</p>}
            {stat.state === 'ready' && (
              <p className="text-base font-bold tabular-nums text-fg">{stat.value}</p>
            )}
            <p className="text-xs text-fg-muted">{label}</p>
          </div>
        ))}
      </div>

      {onRetryMetrics && (
        <Button
          type="button"
          variant="secondary"
          onClick={onRetryMetrics}
          disabled={isRetryingMetrics}
          className="w-full"
        >
          {isRetryingMetrics && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          Try again
        </Button>
      )}

      {(onEditClick || onSettingsClick || onAdminClick) && (
        <div className="flex flex-col gap-2">
          {onEditClick && (
            <Button type="button" variant="default" onClick={onEditClick} className="w-full">
              Edit Neural Profile
            </Button>
          )}
          {onSettingsClick && (
            <Button
              type="button"
              variant="secondary"
              onClick={onSettingsClick}
              className="w-full md:hidden"
            >
              Settings
            </Button>
          )}
          {onAdminClick && (
            <Button
              type="button"
              variant="secondary"
              onClick={onAdminClick}
              className="w-full md:hidden"
            >
              Admin
            </Button>
          )}
        </div>
      )}
    </Card>
  );
};

export default ProfileCard;
