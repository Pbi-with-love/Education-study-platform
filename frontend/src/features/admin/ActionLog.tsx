import React from 'react';
import type { AdminAction } from '@nexus/contracts';
import { actionText, formatDateTime, targetText } from './rules';

export const ActionLog: React.FC<{ actions: AdminAction[] }> = ({ actions }) => (
  <>
    {actions.map((entry) => (
      <li
        key={entry.id}
        className="py-6 first:pt-0 last:pb-0 flex flex-col gap-2 lg:grid lg:grid-cols-[160px_200px_minmax(0,1fr)] lg:gap-6"
      >
        <div className="min-w-0 space-y-1 [overflow-wrap:anywhere] lg:col-start-3 lg:row-start-1">
          <p className="text-sm text-fg">
            <span className="font-bold">{actionText(entry.action)}</span>
            {' · '}
            {targetText(entry)}
          </p>
          <p className="text-sm text-fg-muted max-w-prose whitespace-pre-wrap">{entry.reason}</p>
          {entry.expiresAt && (
            <p className="text-sm text-fg-muted tabular-nums">Until {formatDateTime(entry.expiresAt)}</p>
          )}
        </div>
        <p className="min-w-0 text-sm text-fg-muted [overflow-wrap:anywhere] lg:col-start-2 lg:row-start-1">
          {entry.actor?.displayName ?? 'Deleted account or the server'}
        </p>
        <time
          dateTime={entry.createdAt}
          className="text-xs text-fg-subtle tabular-nums lg:col-start-1 lg:row-start-1"
        >
          {formatDateTime(entry.createdAt)}
        </time>
      </li>
    ))}
  </>
);
