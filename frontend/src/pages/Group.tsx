import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { GroupMessage } from '@nexus/contracts';
import { Page } from '../components/layout/Page';
import { Button } from '../components/ui/button';
import { ConfirmDialog, type ConfirmResult } from '../components/ui/confirm-dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { ReportDialog, type ContentAction, type ReportTarget } from '../features/chat';
import { GroupNotes, PinDialog, usePinNote, type PinTarget } from '../features/notes';
import {
  GROUP_REPORT_PRIVACY_TEXT,
  GroupChat,
  GroupDialogs,
  GroupForm,
  GroupHeader,
  GroupReportsDialog,
  GroupSkeleton,
  groupErrorText,
  groupScreen,
  IN_OTHER_ROOM,
  InviteDialog,
  JoinGroup,
  MemberList,
  myRole,
  RoomCard,
  WeekGoal,
  Challenge,
  useGroupChat,
  useGroupCommands,
  useGroupOutbox,
  useGroupsLive,
  useGroupTools,
  useMediaQuery,
  type GroupMember,
  type PartStatus,
} from '../features/groups';
import { LoadFailed } from '../features/progress';
import { errorText } from '../lib/errors';
import type { HttpError } from '../lib/http';
import {
  groupLastSessionQueryOptions,
  groupQueryOptions,
  groupReportsQueryOptions,
  groupRoomQueryOptions,
  groupStreakQueryOptions,
  joinGroup,
  openGroupRoom,
  reloadGroups,
  removeGroupMember,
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
  const { clearGroupOutbox } = useGroupOutbox(groupId);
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
    if (screen === 'refused' || screen === 'join') {
      clearGroupOutbox();
      return;
    }
    if (screen !== 'gone' || leavingRef.current || !seenRef.current) return;
    clearGroupOutbox();
    toast(`You are no longer in ${seenRef.current.name}.`, { id: `group-gone-${groupId}` });
    onGone();
  }, [screen, groupId, onGone, clearGroupOutbox]);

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
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const submitPin = usePinNote();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeTab: 'chat' | 'notes' | 'about' =
    rawTab === 'notes' ? 'notes' : rawTab === 'about' ? 'about' : 'chat';
  const isDesktop = useMediaQuery('(min-width: 1024px)', true);

  const room = useQuery(groupRoomQueryOptions(groupId));
  const lastSession = useQuery(groupLastSessionQueryOptions(groupId));
  const streak = useQuery(groupStreakQueryOptions(groupId));
  const chat = useGroupChat(groupId);
  const handleLeft = useCallback(() => {
    chat.clearGroupOutbox();
    onGone();
  }, [chat.clearGroupOutbox, onGone]);
  const tools = useGroupTools(group, myUserId, leavingRef, handleLeft);
  const { busyKey, run, mounted, dialog } = tools;
  const inviteOpen = dialog?.kind === 'invite' || dialog?.kind === 'withdrawLink';
  const [roomError, setRoomError] = useState('');
  const [draft, setDraft] = useState('');
  const [reportsOpen, setReportsOpen] = useState(false);
  const [deleteMsgId, setDeleteMsgId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [pinTarget, setPinTarget] = useState<PinTarget | null>(null);

  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null);
  const reportTriggerRef = useRef<HTMLButtonElement | null>(null);
  const pinTriggerRef = useRef<HTMLButtonElement | null>(null);
  const reportsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const messageListRef = useRef<HTMLDivElement | null>(null);

  const role = myRole(group, myUserId);
  // Unknown until the room has been read, and then nothing is claimed about it.
  const inOtherRoom =
    partStatus(room) === 'loaded' &&
    Boolean(currentRoomId) &&
    currentRoomId !== room.data?.room?.id;

  useEffect(() => {
    if (role === 'member') {
      setReportsOpen(false);
    }
  }, [role]);

  const reportsQuery = useQuery({
    ...groupReportsQueryOptions(groupId),
    enabled: reportsOpen && role !== 'member',
  });

  function handleTabChange(next: string) {
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'about' || next === 'notes') {
      nextParams.set('tab', next);
    } else {
      nextParams.delete('tab');
    }
    setSearchParams(nextParams, { replace: true });
  }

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

  function handlePinMessage(message: GroupMessage, trigger: HTMLButtonElement | null) {
    pinTriggerRef.current = trigger;
    setPinTarget({
      messageId: message.id,
      body: message.body,
      contributorName: message.senderName || 'Deleted user',
    });
  }

  function handleMessageAction(
    action: ContentAction,
    message: GroupMessage,
    trigger: HTMLButtonElement | null,
  ) {
    if (action === 'delete') {
      deleteTriggerRef.current = trigger;
      setDeleteMsgId(message.id);
      return;
    }
    reportTriggerRef.current = trigger;
    setReportTarget({
      targetType: 'message',
      targetId: message.id,
      previewText: message.body,
      title: `Report message from ${message.senderName || 'Deleted user'}`,
    });
  }

  function handleReportMember(member: GroupMember, trigger: HTMLButtonElement | null) {
    reportTriggerRef.current = trigger;
    setReportTarget({
      targetType: 'user',
      targetId: member.userId,
      previewText: member.displayName,
      title: `Report ${member.displayName}`,
    });
  }

  async function handleDeleteMessage(messageId: string): Promise<ConfirmResult> {
    const res = await chat.removeMessage(messageId);
    if (res.ok && reportsOpen) {
      void reportsQuery.refetch();
    } else if (res.ok === false && res.code === 'NOT_MODERATOR') {
      void reloadGroups(queryClient);
    }
    return res;
  }

  async function handleRemoveReportedMember(userId: string): Promise<ConfirmResult> {
    try {
      await removeGroupMember(groupId, userId);
      void reloadGroups(queryClient);
      void reportsQuery.refetch();
      return { ok: true };
    } catch (error) {
      if ((error as HttpError | null)?.code === 'NOT_MODERATOR') {
        void reloadGroups(queryClient);
      }
      return { ok: false, message: groupErrorText(error) };
    }
  }

  const isMobileChat = !isDesktop && activeTab === 'chat';

  const chatNode = (
    <GroupChat
      myUserId={myUserId}
      role={role}
      members={group.members}
      messages={chat.messages}
      outbox={chat.outbox}
      isLoading={chat.isLoading}
      isError={chat.isError}
      errorText={chat.errorText}
      hasOlder={chat.hasOlder}
      olderStatus={chat.olderStatus}
      reachedStart={chat.reachedStart}
      lastOlderAddedCount={chat.lastOlderAddedCount}
      lastSession={lastSession.data?.lastSession}
      lastSessionStatus={partStatus(lastSession)}
      isVisible={(isDesktop && activeTab !== 'notes') || activeTab === 'chat'}
      activeTab={activeTab === 'about' ? 'about' : 'chat'}
      draft={draft}
      onDraftChange={setDraft}
      fillHeight={isMobileChat}
      onRetry={chat.refetch}
      onRetryLastSession={() => void lastSession.refetch()}
      onLoadOlder={() => void chat.loadOlder()}
      onSend={chat.sendMessage}
      onRetryOutbox={chat.retryMessage}
      onDeleteOutbox={chat.deleteOutboxMessage}
      onMessageAction={handleMessageAction}
      onPinMessage={handlePinMessage}
      scrollContainerRef={messageListRef}
    />
  );

  const aboutNode = (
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
      <WeekGoal groupId={groupId} owner={role === 'owner'} />
      <Challenge group={group} owner={role === 'owner'} />
      <MemberList
        group={group}
        myUserId={myUserId}
        role={role}
        busyKey={busyKey}
        headingRef={tools.membersRef}
        onAction={tools.act}
        onInvite={(trigger) => tools.open({ kind: 'invite' }, trigger)}
        onReport={handleReportMember}
      />
      {role !== 'member' && (
        <Button
          type="button"
          variant="secondary"
          className="w-full"
          onClick={(event) => {
            reportsTriggerRef.current = event.currentTarget;
            setReportsOpen(true);
          }}
        >
          Reports
        </Button>
      )}
    </div>
  );

  return (
    <Page
      className={
        isMobileChat
          ? 'pt-3 pb-3 md:pt-3 md:pb-3 h-[calc(100dvh-var(--topbar-h)-64px)] md:h-[calc(100dvh-var(--topbar-h))] flex flex-col overflow-hidden'
          : undefined
      }
    >
      <GroupHeader
        group={group}
        role={role}
        streak={streak.data?.streak}
        streakFailed={streak.isError}
        compact={isMobileChat}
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
      {isDesktop ? (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_352px]">
          <div className="min-w-0">
            <Tabs
              value={activeTab === 'notes' ? 'notes' : 'chat'}
              onValueChange={handleTabChange}
            >
              <TabsList className="mb-4">
                <TabsTrigger value="chat">Chat</TabsTrigger>
                <TabsTrigger value="notes">Notes</TabsTrigger>
              </TabsList>
              <TabsContent value="chat">{chatNode}</TabsContent>
              <TabsContent value="notes">
                {activeTab === 'notes' && <GroupNotes groupId={groupId} />}
              </TabsContent>
            </Tabs>
          </div>
          {aboutNode}
        </div>
      ) : (
        <Tabs
          value={activeTab}
          onValueChange={handleTabChange}
          className={isMobileChat ? 'flex-1 min-h-0 flex flex-col' : undefined}
        >
          <TabsList className={isMobileChat ? 'mb-3 w-full shrink-0' : 'mb-4 w-full'}>
            <TabsTrigger value="chat">Chat</TabsTrigger>
            <TabsTrigger value="notes">Notes</TabsTrigger>
            <TabsTrigger value="about">About</TabsTrigger>
          </TabsList>
          <TabsContent
            value="chat"
            className={isMobileChat ? 'flex-1 min-h-0 flex flex-col' : undefined}
          >
            {chatNode}
          </TabsContent>
          <TabsContent value="notes">
            {activeTab === 'notes' && <GroupNotes groupId={groupId} />}
          </TabsContent>
          <TabsContent value="about">{aboutNode}</TabsContent>
        </Tabs>
      )}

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
      <ConfirmDialog
        open={Boolean(deleteMsgId)}
        title="Delete this message for everyone?"
        confirmLabel="Delete"
        busyLabel="Deleting..."
        destructive
        onConfirm={() => (deleteMsgId ? handleDeleteMessage(deleteMsgId) : Promise.resolve({ ok: true }))}
        onClose={() => setDeleteMsgId(null)}
        onAfterCloseFocus={() => {
          if (deleteTriggerRef.current?.isConnected) deleteTriggerRef.current.focus();
          else messageListRef.current?.focus();
        }}
      />
      <ReportDialog
        open={Boolean(reportTarget)}
        groupId={groupId}
        privacyText={GROUP_REPORT_PRIVACY_TEXT}
        target={reportTarget}
        onSubmit={chat.submitReport}
        onClose={() => setReportTarget(null)}
        onAfterCloseFocus={() => {
          if (reportTriggerRef.current?.isConnected) reportTriggerRef.current.focus();
        }}
      />
      <PinDialog
        open={Boolean(pinTarget)}
        target={pinTarget}
        group={{ id: group.id, name: group.name }}
        onSubmit={submitPin}
        onOpenNotes={() => void navigate('/notes')}
        onClose={() => setPinTarget(null)}
        onAfterCloseFocus={() => {
          if (pinTriggerRef.current?.isConnected) pinTriggerRef.current.focus();
        }}
      />
      <GroupReportsDialog
        open={reportsOpen && role !== 'member'}
        group={group}
        myUserId={myUserId}
        role={role}
        messages={chat.messages}
        reports={reportsQuery.data?.reports ?? []}
        isLoading={reportsQuery.isPending}
        error={reportsQuery.isError ? groupErrorText(reportsQuery.error) : ''}
        onRetry={() => void reportsQuery.refetch()}
        onDeleteMessage={handleDeleteMessage}
        onRemoveMember={handleRemoveReportedMember}
        onClose={() => setReportsOpen(false)}
        onAfterCloseFocus={() => {
          if (reportsTriggerRef.current?.isConnected) reportsTriggerRef.current.focus();
        }}
      />
    </Page>
  );
};

export default Group;
