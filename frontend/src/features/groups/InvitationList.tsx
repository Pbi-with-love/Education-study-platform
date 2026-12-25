import React from 'react';
import { AlertCircle } from 'lucide-react';
import type { GroupsResponse } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { GroupLogo } from './GroupLogo';
import { GROUP_SIZE } from './rules';

type Invitation = GroupsResponse['invitations'][number];

interface InvitationListProps {
  invitations: Invitation[];
  busyKey: string | null;
  errors: Record<string, string>;
  onJoin: (invitation: Invitation) => void;
  onDecline: (invitation: Invitation) => void;
}

export const InvitationList: React.FC<InvitationListProps> = ({
  invitations,
  busyKey,
  errors,
  onJoin,
  onDecline,
}) => (
  <Card className="p-0 md:p-0">
    <ul className="divide-y divide-line">
      {invitations.map((invitation) => {
        const { group, invitedBy } = invitation;
        const joining = busyKey === `join:${group.id}`;
        const declining = busyKey === `decline:${group.id}`;
        return (
          <li key={group.id} className="space-y-3 p-4 md:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <GroupLogo icon={group.icon} color={group.color} />
                <div className="min-w-0">
                  <p className="break-words text-base font-bold text-fg">{group.name}</p>
                  <p className="text-sm text-fg-muted">
                    {group.memberCount} of {GROUP_SIZE} members ·{' '}
                    {invitedBy ? `${invitedBy.displayName} invited you` : 'You were invited'}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:flex">
                <Button
                  type="button"
                  variant="soft"
                  disabled={joining || declining}
                  aria-label={`Join ${group.name}`}
                  onClick={() => onJoin(invitation)}
                >
                  {joining ? 'Joining...' : 'Join'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={joining || declining}
                  aria-label={`Decline the invitation to ${group.name}`}
                  onClick={() => onDecline(invitation)}
                >
                  {declining ? 'Declining...' : 'Decline'}
                </Button>
              </div>
            </div>
            {errors[group.id] && (
              <p role="alert" className="flex items-start gap-2 text-sm text-danger">
                <AlertCircle size={16} className="mt-1 shrink-0" aria-hidden="true" />
                <span>{errors[group.id]}</span>
              </p>
            )}
          </li>
        );
      })}
    </ul>
  </Card>
);
