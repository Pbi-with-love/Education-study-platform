import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AdminUser } from '@nexus/contracts';
import { PageHeader } from '../../components/layout/Page';
import { Card } from '../../components/ui/card';
import { ReasonDialog } from '../../components/ui/reason-dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import {
  ListFrame,
  PeopleList,
  personCommand,
  SearchField,
  suspendCommand,
  SuspendDialog,
  useAdminCommand,
  useDialogTarget,
  useListParams,
  type PersonAction,
  type RoleCommand,
} from '../../features/admin';
import {
  liftSuspension,
  setRole,
  suspendUser,
  usersQueryOptions,
  type PeopleView,
} from '../../services/adminService';

export interface PeopleProps {
  myUserId: string;
  onRoleGivenUp: () => void;
}

const VIEWS: { value: PeopleView; label: string }[] = [
  { value: 'search', label: 'Search' },
  { value: 'admins', label: 'Admins' },
  { value: 'suspended', label: 'Suspended' },
];
const LIMIT = 50;

const People: React.FC<PeopleProps> = ({ myUserId, onRoleGivenUp }) => {
  const [params, setList] = useListParams();
  const view = VIEWS.find((v) => v.value === params.get('view'))?.value ?? 'search';
  const q = (params.get('q') ?? '').trim().slice(0, LIMIT);
  const waiting = view === 'search' && !q;

  const query = useQuery({ ...usersQueryOptions(view, view === 'search' ? q : ''), enabled: !waiting });
  const users = query.data?.users ?? [];
  const run = useAdminCommand();
  const dialog = useDialogTarget<{ user: AdminUser; action: PersonAction }>();
  const user = dialog.target?.user ?? null;
  const action = dialog.target?.action;
  const [roleAction, setRoleAction] = useState<RoleCommand>('grant');
  const isMe = user?.person.userId === myUserId;
  const words = personCommand(roleAction, user?.person.displayName ?? '', isMe);

  const show = (next: { view?: string; q?: string }, replace = false) => {
    const values = { view, q, ...next };
    setList({ view: values.view === 'search' ? undefined : values.view, q: values.q }, replace);
  };

  const handleAction = (target: AdminUser, next: PersonAction, opener: HTMLElement) => {
    if (next === 'grant' || next === 'revoke' || next === 'lift') setRoleAction(next);
    dialog.show({ user: target, action: next }, opener);
  };

  const submitRole = (reason: string) => {
    if (!user) return Promise.resolve(null);
    const { userId } = user.person;
    const request =
      roleAction === 'lift'
        ? () => liftSuspension(userId, reason)
        : () => setRole(userId, roleAction === 'grant' ? 'admin' : 'user', reason);
    // Without my own role the admin lists would be refused: leave instead of loading them.
    const onDone = roleAction === 'revoke' && isMe ? onRoleGivenUp : undefined;
    return run(request, { ...words.command, onDone });
  };

  return (
    <>
      <PageHeader title="People" />
      <Tabs value={view} onValueChange={(value) => show({ view: value })}>
        <TabsList className="w-full sm:w-auto sm:self-start" aria-label="Which people">
          {VIEWS.map(({ value, label }) => (
            <TabsTrigger key={value} value={value} className="px-3 sm:px-4">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={view} className="mt-4 space-y-4">
          {view === 'search' && (
            <SearchField label="Search people" value={q} maxLength={LIMIT} onSearch={(word) => show({ q: word }, true)} />
          )}
          {waiting ? (
            <Card>
              <p className="text-sm text-fg-muted">Search by name or username.</p>
            </Card>
          ) : (
            <>
              <ListFrame
                query={query}
                isEmpty={users.length === 0}
                empty={view === 'suspended' ? 'Nobody is suspended.' : 'Nobody found.'}
              >
                <PeopleList users={users} myUserId={myUserId} onAction={handleAction} />
              </ListFrame>
              {users.length >= LIMIT && (
                <p role="status" className="text-sm text-fg-muted">
                  Only the first 50 are shown. Type more of the name.
                </p>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>

      <ReasonDialog
        open={dialog.open && (action === 'grant' || action === 'revoke' || action === 'lift')}
        title={words.title}
        text={words.text}
        confirmLabel={words.confirmLabel}
        busyLabel={words.busyLabel}
        destructive={words.destructive}
        onSubmit={submitRole}
        onClose={dialog.close}
        onAfterCloseFocus={dialog.restoreFocus}
      />
      <SuspendDialog
        open={dialog.open && (action === 'suspend' || action === 'change')}
        person={user?.person ?? null}
        isChange={Boolean(user?.suspension)}
        onClose={dialog.close}
        onAfterCloseFocus={dialog.restoreFocus}
        onSubmit={(until, reason) => {
          if (!user) return Promise.resolve(null);
          const { userId, displayName } = user.person;
          return run(
            () => suspendUser(userId, { until, reason }),
            suspendCommand(displayName, Boolean(user.suspension)),
          );
        }}
      />
    </>
  );
};

export default People;
