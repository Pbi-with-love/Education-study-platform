import React from 'react';
import { Activity } from 'lucide-react';
import type { ActivityFeedItem } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { formatMinutes } from '../progress';
import { ACTIVITY_ICONS, formatRelativeTime } from './constants';

interface ActivityFeedSectionProps {
  feed: readonly ActivityFeedItem[] | null;
  onOpenSummary?: (sessionId: string) => void;
}

const LOADING_ROWS = ['first', 'second', 'third'];

function sessionStudiedDetails(item: ActivityFeedItem): string | null {
  if (item.activity_type !== 'session_studied' || !item.metadata) return null;
  const { studyMinutes, focusMinutes } = item.metadata;
  const parts: string[] = [];
  if (typeof studyMinutes === 'number' && Number.isFinite(studyMinutes)) {
    parts.push(`${formatMinutes(studyMinutes)} studied`);
  }
  if (typeof focusMinutes === 'number' && Number.isFinite(focusMinutes)) {
    parts.push(`${formatMinutes(focusMinutes)} focus`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

const ActivityFeedSection: React.FC<ActivityFeedSectionProps> = ({ feed, onOpenSummary }) => (
  <section>
    <Card className="space-y-4">
      <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2">
        <Activity className="text-accent shrink-0" size={20} aria-hidden="true" />
        Activity Feed
      </h3>
      {feed === null ? (
        <div aria-hidden="true" className="space-y-3">
          {LOADING_ROWS.map((key) => (
            <div key={key} className="h-4 w-full rounded-full bg-surface-3" />
          ))}
        </div>
      ) : feed.length === 0 ? (
        <p className="text-sm text-fg-muted">No activity yet.</p>
      ) : (
        <div className="divide-y divide-line">
          {feed.map((item, i) => {
            const IconComponent = ACTIVITY_ICONS[item.activity_type] || ACTIVITY_ICONS.default;
            const summarySessionId =
              item.activity_type === 'session_studied' && item.entity_id ? item.entity_id : null;
            const details = sessionStudiedDetails(item);
            return (
              <div key={item.id || i} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                <div className="size-9 rounded-xl bg-surface-2 flex items-center justify-center shrink-0">
                  <IconComponent size={16} className="text-fg-muted" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm text-fg break-words">
                      {item.summary || item.activity_type}
                    </p>
                    {details && <p className="text-xs text-fg-muted mt-1">{details}</p>}
                    <p className="text-xs text-fg-subtle mt-1">
                      {formatRelativeTime(item.created_at)}
                    </p>
                  </div>
                  {summarySessionId && (
                    <Button
                      type="button"
                      variant="secondary"
                      aria-label={`View summary: ${item.summary || item.activity_type}`}
                      onClick={() => onOpenSummary?.(summarySessionId)}
                      className="shrink-0 self-start sm:self-center"
                    >
                      View summary
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  </section>
);

export default ActivityFeedSection;
