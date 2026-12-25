import React from 'react';
import type { AdminUser } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { PersonAvatar } from './PersonAvatar';
import { formatDate, personActions, suspensionText, type PersonAction } from './rules';

interface PeopleListProps {
  users: AdminUser[];
  myUserId: string;
  onAction: (user: AdminUser, action: PersonAction, opener: HTMLElement) => void;
}

const BUTTONS: Record<PersonAction, { label: string; name: (person: string) => string }> = {
  suspend: { label: 'Suspend', name: (p) => `Suspend ${p}` },
  change: { label: 'Change suspension', name: (p) => `Change suspension of ${p}` },
  lift: { label: 'Lift suspension', name: (p) => `Lift suspension of ${p}` },
  grant: { label: 'Make admin', name: (p) => `Make ${p} an admin` },
  revoke: { label: 'Take admin role away', name: (p) => `Take admin role away from ${p}` },
};

export const PeopleList: React.FC<PeopleListProps> = ({ users, myUserId, onAction }) => (
  <>
    {users.map((user) => {
      const { person } = user;
      return (
        <li key={person.userId} className="py-6 first:pt-0 last:pb-0 flex flex-col gap-4 md:flex-row md:items-center">
          <div className="min-w-0 flex-1 flex items-center gap-4">
            <PersonAvatar person={person} />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="max-w-full truncate text-base font-bold text-fg" title={person.displayName}>
                  {person.displayName}
                </span>
                {user.role === 'admin' && <Badge variant="primary">Admin</Badge>}
                {person.userId === myUserId && <Badge>You</Badge>}
              </div>
              <p className="truncate text-sm text-fg-muted" title={`@${person.username}`}>
                @{person.username}
              </p>
              <p className="text-sm text-fg-muted">Joined {formatDate(user.createdAt)}</p>
              {user.suspension && <p className="text-sm text-fg">{suspensionText(user.suspension)}</p>}
            </div>
          </div>
          {/* A single button takes the whole width of a phone. */}
          <div className="grid grid-cols-2 gap-2 *:only:col-span-2 md:flex md:shrink-0">
            {personActions(user, myUserId).map((action) => (
              <Button
                key={action}
                type="button"
                variant="secondary"
                className="whitespace-normal"
                aria-label={BUTTONS[action].name(person.displayName)}
                onClick={(event) => onAction(user, action, event.currentTarget)}
              >
                {BUTTONS[action].label}
              </Button>
            ))}
          </div>
        </li>
      );
    })}
  </>
);
