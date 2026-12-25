import React, { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { PersonLink } from '../../components/ui/person-link';
import { contributorName } from './rules';

const FOLD_LENGTH = 280;
const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function formatSaidAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return DATE_FORMATTER.format(date);
}

export interface NoteCardProps {
  noteId: string;
  header?: React.ReactNode;
  body: string;
  saidAt: string;
  contributor: { userId: string | null; displayName: string; avatarUrl: string | null };
  question?: { body: string } | null;
  group?: { id: string; name: string } | null;
  pinnedBy?: { userId?: string | null; displayName: string } | null;
  contextLine?: string | null;
  status?: string | null;
  error?: string | null;
  menu?: React.ReactNode;
  footer?: React.ReactNode;
}

export const NoteCard: React.FC<NoteCardProps> = ({
  noteId,
  header = null,
  body,
  saidAt,
  contributor,
  question = null,
  group = null,
  pinnedBy = null,
  contextLine = null,
  status = null,
  error = null,
  menu = null,
  footer = null,
}) => {
  const [expanded, setExpanded] = useState(false);
  const canFold = body.length > FOLD_LENGTH;
  const visibleBody = canFold && !expanded ? `${body.slice(0, FOLD_LENGTH)}…` : body;
  const author = contributorName(contributor);

  return (
    <article
      data-note-id={noteId}
      className="glass rounded-2xl p-4 md:p-6 space-y-3"
    >
      {/* With a header the menu sits beside it, so its 44 px do not push the lines apart. */}
      {header && (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">{header}</div>
          {menu && <div className="shrink-0">{menu}</div>}
        </div>
      )}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm text-fg max-w-prose whitespace-pre-wrap break-words">
            {visibleBody}
          </p>
          {canFold && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded ? 'Show less' : 'Show more'}
            </Button>
          )}
        </div>
        {!header && menu && <div className="shrink-0">{menu}</div>}
      </div>

      {question && (
        <p className="text-sm text-fg-muted max-w-prose break-words">
          Answer to: {question.body}
        </p>
      )}

      {/* The 44 px of the name links must not count as space around the line. */}
      <div
        className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted ${header ? '-my-3' : ''}`}
      >
        <p className="flex flex-wrap items-center gap-x-1">
          <PersonLink userId={contributor.userId} name={author} className="my-0 py-0" /> said this on{' '}
          {formatSaidAt(saidAt)}
        </p>
        {group && <p>From {group.name}</p>}
        {pinnedBy && (
          <p className="flex flex-wrap items-center gap-x-1">
            Pinned by{' '}
            <PersonLink userId={pinnedBy.userId} name={contributorName(pinnedBy)} className="my-0 py-0" />
          </p>
        )}
        {contextLine && <p>{contextLine}</p>}
      </div>

      {status && <p className="text-sm font-bold text-fg-muted">{status}</p>}

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger flex items-start gap-2"
        >
          <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {footer && <div className="flex flex-wrap items-center gap-3 pt-1">{footer}</div>}
    </article>
  );
};
