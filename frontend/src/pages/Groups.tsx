import React, { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Page, PageHeader } from '../components/layout/Page';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import {
  GroupForm,
  GroupList,
  InvitationList,
  useGroupCommands,
  useGroupsLive,
} from '../features/groups';
import { LoadFailed } from '../features/progress';
import { errorText } from '../lib/errors';
import { adminViewText, groupMembersSeeText } from '../lib/privacyTexts';
import {
  createGroup,
  deleteGroupInvitation,
  groupsQueryOptions,
  joinGroup,
} from '../services/groupService';

interface GroupsProps {
  myUserId: string;
  onOpenGroup: (groupId: string) => void;
}

const Groups: React.FC<GroupsProps> = ({ myUserId, onOpenGroup }) => {
  useGroupsLive();
  const query = useQuery(groupsQueryOptions);
  const { busyKey, run, mounted } = useGroupCommands();
  const [isCreating, setIsCreating] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState('');
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const invitations = query.data?.invitations ?? [];

  async function answer(groupId: string, key: 'join' | 'decline') {
    setStatus('');
    setErrors({});
    const result = await run(`${key}:${groupId}`, () =>
      key === 'join' ? joinGroup(groupId) : deleteGroupInvitation(groupId, myUserId),
    );
    if (!mounted.current) return;
    if (result.ok === false) {
      setErrors((all) => ({ ...all, [groupId]: result.message }));
    } else if (key === 'join') {
      onOpenGroup(groupId);
    } else {
      setStatus('Invitation declined.');
      headingRef.current?.focus();
    }
  }

  return (
    <Page>
      <PageHeader
        title="Groups"
        description="Your study groups and the invitations waiting for you."
        action={
          <Button type="button" onClick={() => setIsCreating(true)}>
            <Plus size={20} aria-hidden="true" />
            Create a group
          </Button>
        }
      />
      <p role="status" className="sr-only">
        {status}
      </p>
      {/* A refusal whose invitation is gone has no row left to stand in. */}
      {Object.entries(errors)
        .filter(([id, message]) => message && !invitations.some((i) => i.group.id === id))
        .map(([id, message]) => (
          <p key={id} role="alert" className="mb-4 rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger">
            {message}
          </p>
        ))}

      <div className="space-y-8 md:space-y-12">
        {invitations.length > 0 && (
          <section>
            <h3 className="mb-4 text-xl font-display font-bold text-fg">Invitations</h3>
            <div className="mb-4 space-y-1 text-sm text-fg-muted max-w-prose">
              <p>{groupMembersSeeText}</p>
              <p>{adminViewText("the group's room")}</p>
            </div>
            <InvitationList
              invitations={invitations}
              busyKey={busyKey}
              errors={errors}
              onJoin={({ group }) => void answer(group.id, 'join')}
              onDecline={({ group }) => void answer(group.id, 'decline')}
            />
          </section>
        )}

        <section>
          <h3 ref={headingRef} tabIndex={-1} className="mb-4 text-xl font-display font-bold text-fg">
            Your groups
          </h3>
          {query.data ? (
            query.data.groups.length > 0 ? (
              <GroupList groups={query.data.groups} />
            ) : (
              <Card>
                <p className="text-sm text-fg-muted max-w-prose">
                  You are in no group yet. Make one for the people you study with.
                </p>
              </Card>
            )
          ) : query.isError ? (
            <LoadFailed
              message={errorText(query.error)}
              onRetry={() => void query.refetch()}
              isRetrying={query.isFetching}
            />
          ) : (
            <Card className="space-y-4">
              <p role="status" className="sr-only">
                Loading your groups.
              </p>
              {[0, 1, 2].map((row) => (
                <div key={row} aria-hidden="true" className="flex items-center gap-3">
                  <div className="size-12 rounded-xl bg-surface-3" />
                  <div className="h-4 w-full max-w-64 rounded-lg bg-surface-3" />
                </div>
              ))}
            </Card>
          )}
        </section>
      </div>

      <GroupForm
        open={isCreating}
        mode="create"
        isBusy={busyKey === 'create'}
        onClose={() => setIsCreating(false)}
        onSubmit={async (values) => {
          const result = await run('create', () => createGroup(values));
          if (result.ok && mounted.current) onOpenGroup(result.value.group.id);
          return result;
        }}
      />
    </Page>
  );
};

export default Groups;
