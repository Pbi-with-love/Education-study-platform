import React from 'react';
import type { Person } from '@nexus/contracts';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const PersonAvatar: React.FC<{ person: Person }> = ({ person }) => (
  <div className="size-10 shrink-0 rounded-full overflow-hidden bg-surface-3 border border-line flex items-center justify-center text-xs font-bold text-fg">
    {person.avatarUrl ? (
      <img src={person.avatarUrl} alt="" className="size-full object-cover" />
    ) : (
      <span aria-hidden="true">{getInitials(person.displayName || person.username)}</span>
    )}
  </div>
);
