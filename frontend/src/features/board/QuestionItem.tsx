import React from 'react';
import { Link } from 'react-router';
import { CheckCircle2, HelpCircle } from 'lucide-react';
import type { Contributor } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { Cover } from '../../components/ui/cover';
import { PersonLink } from '../../components/ui/person-link';
import { formatRelativeTime } from '../notifications';
import { answerCountText } from './rules';

export interface QuestionItemProps {
  id: string;
  body: string;
  topic: { id: string; name: string };
  isAnonymous: boolean;
  author: Contributor | null;
  publishedAt: string;
  answerCount: number;
  hasAcceptedAnswer: boolean;
  isCovered: boolean;
  folded?: boolean;
  extraMeta?: string;
  menu?: React.ReactNode;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const QuestionItem: React.FC<QuestionItemProps> = ({
  id,
  body,
  topic,
  isAnonymous,
  author,
  publishedAt,
  answerCount,
  hasAcceptedAnswer,
  isCovered,
  folded = true,
  extraMeta,
  menu,
}) => {
  const time = formatRelativeTime(publishedAt);
  const authorName = author?.displayName ?? 'Deleted user';
  const href = `/board/${encodeURIComponent(id)}`;

  const bodyContent = folded ? (
    <Link
      to={href}
      className="rounded-xl text-base text-fg hover:text-primary active:text-fg-muted whitespace-pre-wrap [overflow-wrap:anywhere] line-clamp-4 max-w-prose"
    >
      {body}
    </Link>
  ) : (
    <p className="text-base text-fg whitespace-pre-wrap [overflow-wrap:anywhere] max-w-prose">
      {body}
    </p>
  );

  return (
    <Card className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {isAnonymous ? (
            <span className="inline-flex items-center gap-2 text-sm font-bold text-fg-muted">
              <HelpCircle size={16} className="text-fg-muted shrink-0" aria-hidden="true" />
              <span>Anonymous</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 min-w-0">
              <span className="size-8 rounded-full bg-surface-3 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold text-fg">
                {author?.avatarUrl ? (
                  <img src={author.avatarUrl} alt="" className="size-full object-cover" />
                ) : (
                  <span aria-hidden="true">{getInitials(authorName)}</span>
                )}
              </span>
              <PersonLink
                userId={author?.userId ?? null}
                name={authorName}
                className="text-sm font-bold text-fg"
              />
            </span>
          )}
          <span aria-hidden="true" className="text-fg-subtle">
            ·
          </span>
          <time
            dateTime={publishedAt}
            title={time.title}
            className="text-xs text-fg-subtle tabular-nums shrink-0"
          >
            {time.label}
          </time>
          <Badge variant="neutral">{topic.name}</Badge>
        </div>
        {menu && <div className="shrink-0">{menu}</div>}
      </div>

      {isCovered ? (
        <div className="space-y-3">
          <Cover text="Reported by several people." buttonLabel="Show anyway">
            {bodyContent}
          </Cover>
          {folded && (
            <div>
              <Link
                to={href}
                className="-ml-3 inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-bold text-primary hover:bg-primary-tint active:bg-primary-tint-active"
              >
                Open question
              </Link>
            </div>
          )}
        </div>
      ) : (
        bodyContent
      )}

      <div className="flex flex-wrap items-center gap-3 text-xs text-fg-muted">
        <span className="tabular-nums">{answerCountText(answerCount)}</span>
        {hasAcceptedAnswer && (
          <Badge variant="success" className="gap-1">
            <CheckCircle2 size={14} aria-hidden="true" />
            <span>Accepted answer</span>
          </Badge>
        )}
        {extraMeta && <span className="text-fg-muted">{extraMeta}</span>}
      </div>
    </Card>
  );
};
