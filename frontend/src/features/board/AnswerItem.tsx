import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { BoardAnswer } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { Cover } from '../../components/ui/cover';
import { PersonLink } from '../../components/ui/person-link';
import { formatRelativeTime } from '../notifications';

interface AnswerItemProps {
  answer: BoardAnswer;
  isAcceptedSection?: boolean;
  menu?: React.ReactNode;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const AnswerItem: React.FC<AnswerItemProps> = ({
  answer,
  isAcceptedSection = false,
  menu,
}) => {
  const time = formatRelativeTime(answer.createdAt);
  const authorName = answer.author.displayName || 'Deleted user';

  const bodyNode = (
    <p className="text-sm text-fg whitespace-pre-wrap [overflow-wrap:anywhere] max-w-prose">
      {answer.body}
    </p>
  );

  return (
    <Card className="space-y-3">
      {isAcceptedSection && (
        <div>
          <Badge variant="success" className="gap-1">
            <CheckCircle2 size={14} aria-hidden="true" />
            <span>Accepted answer</span>
          </Badge>
        </div>
      )}

      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="size-8 rounded-full bg-surface-3 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold text-fg">
            {answer.author.avatarUrl ? (
              <img src={answer.author.avatarUrl} alt="" className="size-full object-cover" />
            ) : (
              <span aria-hidden="true">{getInitials(authorName)}</span>
            )}
          </span>
          <PersonLink
            userId={answer.author.userId}
            name={authorName}
            className="text-sm font-bold text-fg"
          />
          <span aria-hidden="true" className="text-fg-subtle">
            ·
          </span>
          <time
            dateTime={answer.createdAt}
            title={time.title}
            className="text-xs text-fg-subtle tabular-nums shrink-0"
          >
            {time.label}
          </time>
        </div>
        {menu && <div className="shrink-0">{menu}</div>}
      </div>

      {answer.isCovered ? (
        <Cover text="Reported by several people." buttonLabel="Show anyway">
          {bodyNode}
        </Cover>
      ) : (
        bodyNode
      )}
    </Card>
  );
};
