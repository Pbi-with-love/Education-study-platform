import type { ReactNode } from 'react';
import type { Person } from '@nexus/contracts';
import { PersonLink } from '../../components/ui/person-link';
import { PersonAvatar } from '../groups';

export function PersonRow({
  person,
  children,
  action,
  isStacked = false,
}: {
  person: Person;
  children?: ReactNode;
  action: ReactNode;
  /** Two buttons go under the text on a phone. */
  isStacked?: boolean;
}) {
  return (
    <li data-row className={`flex gap-3 py-3 first:pt-0 last:pb-0 ${isStacked ? 'flex-wrap items-start sm:flex-nowrap sm:items-center' : 'items-center'}`}>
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
      <div className={`flex shrink-0 flex-wrap justify-end gap-2 ${isStacked ? 'w-full sm:w-auto' : ''}`}>{action}</div>
    </li>
  );
}
