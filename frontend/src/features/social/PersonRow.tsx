import type { ReactNode } from 'react';
import type { Person } from '@nexus/contracts';
import { PersonLink } from '../../components/ui/person-link';
import { PersonAvatar } from '../groups';

export function PersonRow({
  person,
  children,
  action,
}: {
  person: Person;
  children?: ReactNode;
  action: ReactNode;
}) {
  return (
    <li data-row className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
      <PersonAvatar person={person} />
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          <PersonLink userId={person.userId} name={person.displayName} />
        </p>
        <p className="truncate text-xs text-fg-muted" title={`@${person.username}`}>
          @{person.username}
        </p>
        {children}
      </div>
      <div className="flex shrink-0 flex-wrap justify-end gap-2">{action}</div>
    </li>
  );
}
