import type { ReactNode } from 'react';
import type { SkillNode } from '@nexus/contracts';
import { Badge, getCategoryBadgeVariant } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { counted, formatMinutes, topicBars } from './progress';

export interface TopicMinutesProps {
  skills: readonly SkillNode[] | null;
  emptyText?: string;
  title?: string;
  icon?: ReactNode;
}

const DEFAULT_EMPTY_TEXT =
  'No topics yet. They appear after your first session in a room with a topic.';

/** Card displaying studied topics with relative time bars and session counts. */
export function TopicMinutes({
  skills,
  emptyText = DEFAULT_EMPTY_TEXT,
  title,
  icon,
}: TopicMinutesProps) {
  const heading = title ? (
    <h3 className="text-xl font-display font-bold text-fg flex items-center gap-2 mb-4">
      {icon}
      {title}
    </h3>
  ) : null;

  if (skills === null) {
    return (
      <Card>
        {heading}
        <div aria-hidden="true" className="space-y-4">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="h-4 w-32 rounded-full bg-surface-3" />
                <div className="h-4 w-12 rounded-full bg-surface-3" />
              </div>
              <div className="h-3 w-20 rounded-full bg-surface-3" />
              <div className="h-2 w-full rounded-full bg-surface-3" />
            </div>
          ))}
        </div>
      </Card>
    );
  }

  if (skills.length === 0) {
    return (
      <Card>
        {heading}
        <p className="text-sm text-fg-muted max-w-prose">{emptyText}</p>
      </Card>
    );
  }

  const bars = topicBars(skills);

  return (
    <Card>
      {heading}
      <div className="space-y-6">
        {bars.map((skill, i) => (
          <div key={skill.slug || i} className="space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <span className="min-w-0 font-bold text-fg break-words">{skill.name}</span>
                <Badge variant={getCategoryBadgeVariant(skill.category)}>{skill.category}</Badge>
              </div>
              <span className="shrink-0 text-sm font-bold text-fg tabular-nums">
                {formatMinutes(skill.totalMinutes)}
              </span>
            </div>
            <p className="text-xs text-fg-muted">{counted(skill.sessionsJoined, 'session')}</p>
            <div
              aria-hidden="true"
              className="h-2 w-full overflow-hidden rounded-full bg-surface-3"
            >
              {skill.pct > 0 && (
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${skill.pct}%` }}
                />
              )}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
