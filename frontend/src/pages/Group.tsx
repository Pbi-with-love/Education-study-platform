import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useQuery } from '@tanstack/react-query';
import { Page } from '../components/layout/Page';
import {
  GroupDialogs,
  GroupForm,
  GroupHeader,
  GroupSkeleton,
  groupErrorText,
  groupScreen,
  IN_OTHER_ROOM,
  InviteDialog,
  JoinGroup,
  LastSession,
  MemberList,
  myRole,
  RoomCard,
  useGroupCommands,
  useGroupsLive,
  useGroupTools,
  type PartStatus,
} from '../features/groups';
import { LoadFailed } from '../features/progress';
import { errorText } from '../lib/errors';
import type { HttpError } from '../lib/http';
import {
  groupLastSessionQueryOptions,
  groupQueryOptions,
  groupRoomQueryOptions,
  groupStreakQueryOptions,
  joinGroup,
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
  const { groupId, inviteCode, onGone, onCodeUsed } = props;
  useGroupsLive();
  const query = useQuery(groupQueryOptions(groupId, inviteCode));
  // The group as I last saw it as a member: it tells "removed" from "never in it".
  const seenRef = useRef<MemberGroup | null>(null);
  const leavingRef = useRef(false);
  if (query.data?.kind === 'member') seenRef.current = query.data.group;
  const screen = groupScreen({
    data: query.data,
    error: query.error,
    wasMember: seenRef.current !== null,
  });
  const { busyKey, run } = useGroupCommands();
  const [joinError, setJoinError] = useState('');
  const isMember = query.data?.kind === 'member';

  // Whoever is in the group needs the code no longer, whether they just joined or were already.
  useEffect(() => {
    if (isMember && inviteCode) onCodeUsed();
  }, [isMember, inviteCode, onCodeUsed]);

  useEffect(() => {
    if (screen !== 'gone' || leavingRef.current || !seenRef.current) return;
    toast(`You are no longer in ${seenRef.current.name}.`, { id: `group-gone-${groupId}` });
    onGone();
  }, [screen, groupId, onGone]);

  async function handleJoin() {
    setJoinError('');
    const result = await run('join', () => joinGroup(groupId, inviteCode));
    if (result.ok === false) setJoinError(result.message);
  }

  // Kept on screen while I am on the way out.
  if ((screen === 'page' || screen === 'gone') && seenRef.current) {
    return <MemberPage {...props} group={seenRef.current} leavingRef={leavingRef} />;
  }

  if (screen === 'refused' || screen === 'join' || (screen === 'loading' && inviteCode)) {
    // A malformed id reads like a group that does not exist, an over-long code like a dead link.
    const code = (query.error as HttpError | null)?.code;
    const invalid = (inviteCode?.length ?? 0) > 64 ? 'INVITE_INVALID' : 'GROUP_NOT_FOUND';
    return (
      <Page className="pt-12 md:pt-16">
        <JoinGroup
          preview={query.data?.kind === 'guest' ? query.data.preview : undefined}
          refusal={
            screen === 'refused'
              ? groupErrorText(code === 'INVALID_INPUT' ? { code: invalid } : query.error)
              : undefined
          }
          isJoining={busyKey === 'join'}
          error={joinError}
          onJoin={() => void handleJoin()}
          onBack={onGone}
        />
      </Page>
    );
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

type MemberPageProps = GroupProps & { group: MemberGroup; leavingRef: React.RefObject<boolean> };

const MemberPage: React.FC<MemberPageProps> = ({
  leavingRef,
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
  const tools = useGroupTools(group, myUserId, leavingRef, onGone);
  const { busyKey, run, mounted, dialog } = tools;
  const inviteOpen = dialog?.kind === 'invite' || dialog?.kind === 'withdrawLink';
  const [roomError, setRoomError] = useState('');
  const role = myRole(group, myUserId);
  // Unknown until the room has been read, and then nothing is claimed about it.
  const inOtherRoom =
    partStatus(room) === 'loaded' &&
    Boolean(currentRoomId) &&
    currentRoomId !== room.data?.room?.id;

  async function handleOpenRoom() {
    setRoomError('');
    const result = await run('room', () => openGroupRoom(groupId), errorText);
    if (!mounted.current) return;
    if (result.ok === false) return setRoomError(result.message);
    const opened = result.value.room;
    if (!opened) return;
    // The read before may have failed, so this can be the first time I know which room it is.
    if (currentRoomId && currentRoomId !== opened.id) return setRoomError(IN_OTHER_ROOM);
    onOpenRoom(opened.slug || opened.id);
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
            inOtherRoom={inOtherRoom}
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
