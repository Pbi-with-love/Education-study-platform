import React from 'react';
import type { ActivityFeedItem } from '@nexus/contracts';
import { ACTIVITY_ICONS, formatRelativeTime } from './constants';

interface ActivityFeedSectionProps {
  feed: ActivityFeedItem[];
}

const ActivityFeedSection: React.FC<ActivityFeedSectionProps> = ({ feed }) => (
  <section>
    <h3 className="text-xl md:text-2xl font-display font-bold mb-6">Activity Feed</h3>
    {feed.length === 0 ? (
      <p className="text-fg-muted text-sm">No activity yet. Start participating in study rooms!</p>
    ) : (
      <div className="space-y-3">
        {feed.map((item, i) => {
          const IconComponent = ACTIVITY_ICONS[item.activity_type] || ACTIVITY_ICONS.default;
          return (
            <div key={item.id || i} className="glass rounded-2xl p-4 flex items-start gap-4">
              <div className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center shrink-0">
                <IconComponent size={16} className="text-fg-muted" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-white/80">{item.summary || item.activity_type}</p>
                <p className="text-[10px] text-fg-subtle mt-1">{formatRelativeTime(item.created_at)}</p>
              </div>
            </div>
          );
        })}
      </div>
    )}
  </section>
);

export default ActivityFeedSection;
