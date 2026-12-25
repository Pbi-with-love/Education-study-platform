import React from 'react';
import { Link } from 'react-router';
import { roomHref } from './rules';

/** A link that looks like a secondary button: `Button` uses `enabled:`, which no link matches. */
export const LookLink: React.FC<{ slug: string; title: string }> = ({ slug, title }) => (
  <Link
    to={roomHref(slug)}
    aria-label={`Look into the room: ${title}`}
    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-control bg-surface-2 px-4 py-2 text-base font-bold text-fg text-center hover:bg-surface-2-hover hover:border-fg-muted active:bg-surface-2-active"
  >
    Look into the room
  </Link>
);
