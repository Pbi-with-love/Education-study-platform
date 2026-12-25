import React from 'react';
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import type { GroupSummary } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { GroupLogo } from './GroupLogo';
import { GROUP_SIZE } from './rules';

const ROLE_NAMES = { owner: 'Owner', moderator: 'Moderator', member: null };

export const GroupList: React.FC<{ groups: GroupSummary[] }> = ({ groups }) => (
  <Card className="overflow-hidden p-0 md:p-0">
    <ul className="divide-y divide-line">
      {groups.map((group) => (
        <li key={group.id}>
          <Link
            to={`/groups/${group.id}`}
            className="flex items-center gap-3 p-4 md:p-6 hover:bg-surface-2-hover active:bg-surface-2-active focus-visible:-outline-offset-2 transition-colors duration-[var(--duration-interact)] ease-[var(--ease-interact)]"
          >
            <GroupLogo icon={group.icon} color={group.color} />
            <span className="min-w-0 flex-1">
              <span className="block break-words text-base font-bold text-fg">{group.name}</span>
              <span className="block text-sm text-fg-muted">
                {group.memberCount} of {GROUP_SIZE} members
              </span>
            </span>
            {ROLE_NAMES[group.role] && <Badge>{ROLE_NAMES[group.role]}</Badge>}
            <ChevronRight size={20} className="shrink-0 text-fg-subtle" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  </Card>
);
