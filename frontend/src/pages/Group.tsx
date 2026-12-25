import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Page } from '../components/layout/Page';
import {
  GroupDialogs,
  GroupForm,
  GroupHeader,
  GroupSkeleton,
  groupScreen,
  InviteDialog,
  LastSession,
  MemberList,
  myRole,
  RoomCard,
  useGroupTools,
  type PartStatus,
} from '../features/groups';
import { LoadFailed } from '../features/progress';
import { errorText } from '../lib/errors';
import {
  groupLastSessionQueryOptions,
  groupQueryOptions,
  groupRoomQueryOptions,
  groupStreakQueryOptions,
  openGroupRoom,
  type GroupEntry,
} from '../services/groupService';

export interface GroupProps {
  groupId: string;
  inviteCode?: string;
  myUserId: string;
  currentRoomId?: string;
  onOpenRoom: (slug: string) => void;
  onGone: () => void;
  onCodeUsed: () => void;
}

// A failed poll keeps the old answer in the cache; it is not shown.
function partStatus(query: { isError: boolean; data: unknown }): PartStatus {
  if (query.isError) return 'failed';
  return query.data === undefined ? 'loading' : 'loaded';
}

const Group: React.FC<GroupProps> = (props) => {
  const { groupId, inviteCode } = props;
  const query = useQuery(groupQueryOptions(groupId, inviteCode));
  const screen = groupScreen({ data: query.data, error: query.error, wasMember: false });

  if (screen === 'page' && query.data?.kind === 'member') {
    return <MemberPage {...props} group={query.data.group} />;
  }

  return (
    <Page>
      {screen === 'failed' ? (
        <LoadFailed
          message={errorText(query.error)}
          onRetry={() => void query.refetch()}
          isRetrying={query.isFetching}
        />
      ) : (
        <GroupSkeleton />
      )}
    </Page>
  );
};

type MemberGroup = Extract<GroupEntry, { kind: 'member' }>['group'];

const MemberPage: React.FC<GroupProps & { group: MemberGroup }> = ({
  group,
  groupId,
  myUserId,
  currentRoomId,
  onOpenRoom,
  onGone,
}) => {
  const room = useQuery(groupRoomQueryOptions(groupId));
  const lastSession = useQuery(groupLastSessionQueryOptions(groupId));
  const streak = useQuery(groupStreakQueryOptions(groupId));
  const tools = useGroupTools(group, myUserId, onGone);
  const { busyKey, run, mounted, dialog } = tools;
  const inviteOpen = dialog?.kind === 'invite' || dialog?.kind === 'withdrawLink';
  const [roomError, setRoomError] = useState('');
  const role = myRole(group, myUserId);
  const openRoom = room.isError ? null : (room.data?.room ?? null);

  async function handleOpenRoom() {
    setRoomError('');
    const result = await run('room', () => openGroupRoom(groupId), errorText);
    if (!mounted.current) return;
    if (result.ok === false) setRoomError(result.message);
    else if (result.value.room) onOpenRoom(result.value.room.slug || result.value.room.id);
  }

  return (
    <Page>
      <GroupHeader
        group={group}
        role={role}
        streak={streak.data?.streak}
        streakFailed={streak.isError}
        onRetryStreak={() => void streak.refetch()}
        onEdit={(trigger) => tools.open({ kind: 'edit' }, trigger)}
        onLeave={(trigger) => tools.open({ kind: 'leave' }, trigger)}
      />
      <p role="status" className="sr-only">
        {/* The invite dialog announces its own results. */}
        {inviteOpen ? '' : tools.status}
      </p>
      {tools.notice && (
        <p role="alert" className="mb-4 rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger">
          {tools.notice}
        </p>
      )}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_352px] lg:gap-6">
        <div className="min-w-0 space-y-4 lg:space-y-6">
          <RoomCard
            room={room.data?.room}
            status={partStatus(room)}
            isOpening={busyKey === 'room'}
            error={roomError}
            inOtherRoom={Boolean(currentRoomId) && currentRoomId !== openRoom?.id}
            onOpen={() => void handleOpenRoom()}
            onRetry={() => void room.refetch()}
          />
          <LastSession
            lastSession={lastSession.data?.lastSession}
            status={partStatus(lastSession)}
            onRetry={() => void lastSession.refetch()}
          />
        </div>
        <MemberList
          group={group}
          myUserId={myUserId}
          role={role}
          busyKey={busyKey}
          headingRef={tools.membersRef}
          onAction={tools.act}
          onInvite={(trigger) => tools.open({ kind: 'invite' }, trigger)}
        />
      </div>

      <GroupForm
        open={dialog?.kind === 'edit'}
        mode="edit"
        initial={{ name: group.name, icon: group.icon, color: group.color }}
        isBusy={busyKey === 'save'}
        onClose={() => tools.setDialog(null)}
        onAfterCloseFocus={tools.returnFocus}
        onSubmit={(_values, changes) => tools.save(changes)}
      />
      <InviteDialog
        open={inviteOpen}
        group={group}
        busyKey={busyKey}
        status={tools.status}
        linkButtonRef={tools.linkButtonRef}
        onCreateLink={tools.createLink}
        onWithdraw={() => tools.setDialog({ kind: 'withdrawLink' })}
        onInvite={tools.invite}
        onTakeBack={tools.takeBack}
        onClose={() => tools.setDialog(null)}
        onAfterCloseFocus={tools.returnFocus}
      />
      <GroupDialogs
        dialog={dialog}
        group={group}
        myUserId={myUserId}
        onConfirm={tools.confirm}
        onClose={(closed) => tools.setDialog(closed.kind === 'withdrawLink' ? { kind: 'invite' } : null)}
        onAfterCloseFocus={() => {
          if (tools.linkButtonRef.current?.isConnected) tools.linkButtonRef.current.focus();
          else tools.returnFocus();
        }}
      />
    </Page>
  );
};

export default Group;
