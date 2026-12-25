import React from 'react';
import type { Person } from '@nexus/contracts';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0])
    .join('')
    .toUpperCase();
}

export const PersonAvatar: React.FC<{ person: Person; className?: string }> = ({
  person,
  className = 'size-10',
}) =>
  person.avatarUrl ? (
    <img src={person.avatarUrl} alt="" className={`${className} shrink-0 rounded-full object-cover bg-surface-3`} />
  ) : (
    <span
      aria-hidden="true"
      className={`inline-flex ${className} shrink-0 items-center justify-center rounded-full bg-surface-3 text-sm font-bold text-fg`}
    >
      {initials(person.displayName)}
    </span>
  );
