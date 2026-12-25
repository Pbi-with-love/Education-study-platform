import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import type { Person, Question, Room, RoomReportsResponse } from '@nexus/contracts';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../../../components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../../components/ui/tabs';
import type { useRoomAccess } from '../../hooks/useRoomAccess';
import { canDelete, memberActions, type Role } from '../../state/moderation';
import type { CommandResult } from '../../state/RoomProvider';
import type { RoomMessage } from '../../state/roomReducer';
import type { RoomParticipant } from '../../types';
import { ConfirmDialog } from '../../../../components/ui/confirm-dialog';

interface ManageRoomDialogProps {
  open: boolean;
  room: Room;
  myUserId: string;
  myRole: Role;
  isLurking: boolean;
  participants: RoomParticipant[];
  messages: RoomMessage[];
  questions: Question[];
  askedIds: string[];
  access: ReturnType<typeof useRoomAccess>;
  onDeleteMessage: (messageId: string) => Promise<CommandResult>;
  onDeleteQuestion: (questionId: string) => Promise<CommandResult>;
  onClose: () => void;
  onAfterCloseFocus?: () => void;
}

type NestedConfirm =
  | { kind: 'ban'; person: Person }
  | { kind: 'delete_message'; messageId: string }
  | { kind: 'delete_question'; questionId: string }
  | null;

const KIND_LABELS: Record<RoomReportsResponse['reports'][number]['targetType'], string> = {
  message: 'Message',
  question: 'Question',
  user: 'Person',
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const PersonAvatar: React.FC<{ person: Person }> = ({ person }) => {
  const name = person.displayName || person.username;
  return (
    <div className="size-10 shrink-0 rounded-full overflow-hidden bg-surface-3 border border-line flex items-center justify-center text-xs font-bold text-fg">
      {person.avatarUrl ? (
        <img src={person.avatarUrl} alt="" className="size-full object-cover" />
      ) : (
        <span aria-hidden="true">{getInitials(name)}</span>
      )}
    </div>
  );
};

export const ManageRoomDialog: React.FC<ManageRoomDialogProps> = ({
  open,
  room,
  myUserId,
  myRole,
  isLurking,
  participants,
  messages,
  questions,
  askedIds,
  access,
  onDeleteMessage,
  onDeleteQuestion,
  onClose,
  onAfterCloseFocus,
}) => {
  const [tab, setTab] = useState<'banned' | 'moderators' | 'reports'>('banned');
  const [nestedConfirm, setNestedConfirm] = useState<NestedConfirm>(null);
  const bannedPanelRef = useRef<HTMLDivElement | null>(null);
  const modsPanelRef = useRef<HTMLDivElement | null>(null);
  const reportsPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!nestedConfirm) return;
    if (
      nestedConfirm.kind === 'delete_message' &&
      !messages.some((m) => m.id === nestedConfirm.messageId)
    ) {
      setNestedConfirm(null);
    } else if (
      nestedConfirm.kind === 'delete_question' &&
      !questions.some((q) => q.id === nestedConfirm.questionId)
    ) {
      setNestedConfirm(null);
    }
  }, [messages, nestedConfirm, questions]);

  const bannedIds = new Set(access.banned.map((p) => p.userId));
  const moderatorIds = new Set(access.moderators.map((p) => p.userId));

  function targetRoleFor(userId: string): Role {
    const live = participants.find((p) => p.userId === userId);
    if (live) return live.role;
    if (room.hostUserId === userId) return 'host';
    if (moderatorIds.has(userId)) return 'moderator';
    return 'member';
  }

  async function handleUnban(person: Person) {
    const res = await access.runMemberCommand(
      person.userId,
      { action: 'unban' },
      `unban:${person.userId}`,
    );
    if (res.ok) {
      bannedPanelRef.current?.focus();
    }
  }

  async function handleDemote(person: Person) {
    const res = await access.runMemberCommand(
      person.userId,
      { role: 'member' },
      `demote:${person.userId}`,
    );
    if (res.ok) {
      modsPanelRef.current?.focus();
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <DialogContent
          className="min-w-0"
          onCloseAutoFocus={(event) => {
            if (onAfterCloseFocus) {
              event.preventDefault();
              onAfterCloseFocus();
            }
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <DialogTitle>Manage room</DialogTitle>
            <Button
              type="button"
              variant="ghost"
              onClick={() => void access.refreshAll()}
            >
              <RefreshCw size={16} aria-hidden="true" />
              Refresh
            </Button>
          </div>

          {access.actionError && (
            <div
              role="alert"
              className="rounded-xl bg-danger-tint text-danger px-4 py-3 flex items-start gap-2 text-sm"
            >
              <AlertCircle size={16} className="shrink-0 mt-1" aria-hidden="true" />
              <span>{access.actionError}</span>
            </div>
          )}

          <Tabs
            value={tab}
            onValueChange={(val) => {
              if (val === 'banned' || val === 'moderators' || val === 'reports') {
                setTab(val);
                access.setActionError('');
              }
            }}
            className="space-y-4"
          >
            <TabsList className="w-full grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-1">
              <TabsTrigger value="banned" className="px-3 text-xs sm:text-sm">
                Banned
              </TabsTrigger>
              <TabsTrigger value="moderators" className="px-3 text-xs sm:text-sm">
                Moderators
              </TabsTrigger>
              <TabsTrigger value="reports" className="px-3 text-xs sm:text-sm">
                Reports
              </TabsTrigger>
            </TabsList>

            <TabsContent ref={bannedPanelRef} tabIndex={-1} value="banned" className="min-w-0 focus:outline-none">
              {access.isAccessLoading ? (
                <p className="text-sm text-fg-muted py-2">Loading...</p>
              ) : access.accessError ? (
                <div role="alert" className="rounded-xl bg-danger-tint text-danger px-4 py-3 flex items-center justify-between gap-3 text-sm">
                  <span>{access.accessError}</span>
                  <Button type="button" variant="secondary" onClick={access.refetchAccess}>
                    Try again
                  </Button>
                </div>
              ) : access.banned.length === 0 ? (
                <p className="text-sm text-fg-muted py-2">Nobody is banned.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {access.banned.map((person) => {
                    const name = person.displayName || person.username;
                    const rowBusy = access.busyKey === `unban:${person.userId}`;
                    return (
                      <li key={person.userId} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3 min-w-0">
                        <div className="flex items-center gap-3 min-w-[140px] flex-1">
                          <PersonAvatar person={person} />
                          <span className="text-sm font-bold text-fg truncate" title={name}>
                            {name}
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={rowBusy}
                          onClick={() => void handleUnban(person)}
                          className="shrink-0 ml-auto"
                        >
                          Unban
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </TabsContent>

            <TabsContent ref={modsPanelRef} tabIndex={-1} value="moderators" className="min-w-0 focus:outline-none">
              {access.isAccessLoading ? (
                <p className="text-sm text-fg-muted py-2">Loading...</p>
              ) : access.accessError ? (
                <div role="alert" className="rounded-xl bg-danger-tint text-danger px-4 py-3 flex items-center justify-between gap-3 text-sm">
                  <span>{access.accessError}</span>
                  <Button type="button" variant="secondary" onClick={access.refetchAccess}>
                    Try again
                  </Button>
                </div>
              ) : access.moderators.length === 0 ? (
                <p className="text-sm text-fg-muted py-2">There are no moderators.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {access.moderators.map((person) => {
                    const name = person.displayName || person.username;
                    const rowBusy = access.busyKey === `demote:${person.userId}`;
                    return (
                      <li key={person.userId} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3 min-w-0">
                        <div className="flex items-center gap-3 min-w-[140px] flex-1">
                          <PersonAvatar person={person} />
                          <span className="text-sm font-bold text-fg truncate" title={name}>
                            {name}
                          </span>
                        </div>
                        {myRole === 'host' && (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={rowBusy}
                            onClick={() => void handleDemote(person)}
                            className="shrink-0 ml-auto"
                          >
                            Remove as moderator
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </TabsContent>

            <TabsContent ref={reportsPanelRef} tabIndex={-1} value="reports" className="space-y-3 focus:outline-none">
              <p className="text-xs text-fg-muted">Reports do not show who sent them.</p>
              {access.isReportsLoading ? (
                <p className="text-sm text-fg-muted py-2">Loading...</p>
              ) : access.reportsError ? (
                <div role="alert" className="rounded-xl bg-danger-tint text-danger px-4 py-3 flex items-center justify-between gap-3 text-sm">
                  <span>{access.reportsError}</span>
                  <Button type="button" variant="secondary" onClick={access.refetchReports}>
                    Try again
                  </Button>
                </div>
              ) : access.reports.length === 0 ? (
                <p className="text-sm text-fg-muted py-2">No reports.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {access.reports.map((report) => {
                    const person = !report.isAnonymous ? report.reportedUser : null;
                    const canBanPerson =
                      Boolean(person) &&
                      !bannedIds.has(person!.userId) &&
                      memberActions(
                        { userId: myUserId, role: myRole },
                        { userId: person!.userId, role: targetRoleFor(person!.userId) },
                      ).includes('ban');

                    const loadedMsg =
                      report.targetType === 'message'
                        ? messages.find((m) => m.id === report.targetId)
                        : undefined;
                    const loadedQ =
                      report.targetType === 'question'
                        ? questions.find((q) => q.id === report.targetId)
                        : undefined;

                    const canDeleteTarget =
                      (loadedMsg &&
                        canDelete({
                          isAuthor: loadedMsg.senderUserId === myUserId,
                          isHost: myRole === 'host',
                          isModerator: myRole === 'moderator',
                          isWatching: isLurking,
                        })) ||
                      (loadedQ &&
                        canDelete({
                          isAuthor: askedIds.includes(loadedQ.id),
                          isHost: myRole === 'host',
                          isModerator: myRole === 'moderator',
                          isWatching: isLurking,
                        }));

                    return (
                      <li key={report.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <Badge variant="neutral">{KIND_LABELS[report.targetType]}</Badge>
                          <span className="text-xs text-fg-muted">{formatDate(report.createdAt)}</span>
                        </div>

                        {report.content && (
                          <p className="text-sm text-fg bg-surface-2 rounded-xl p-3 break-words whitespace-pre-wrap">
                            {report.content}
                          </p>
                        )}

                        <p className="text-sm text-fg-muted break-words">Reason: {report.reason}</p>

                        {report.isAnonymous ? (
                          <p className="text-xs text-fg-muted">
                            Anonymous question. The person who asked is not shown.
                          </p>
                        ) : person ? (
                          <div className="flex items-center gap-2 min-w-0">
                            <PersonAvatar person={person} />
                            <span className="text-sm font-bold text-fg truncate">
                              {person.displayName || person.username}
                            </span>
                          </div>
                        ) : (
                          <p className="text-xs text-fg-muted">Deleted user</p>
                        )}

                        {(canBanPerson || canDeleteTarget) && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {canBanPerson && person && (
                              <Button
                                type="button"
                                variant="secondary"
                                className="text-danger hover:text-danger"
                                onClick={() => setNestedConfirm({ kind: 'ban', person })}
                              >
                                Ban
                              </Button>
                            )}
                            {canDeleteTarget && loadedMsg && (
                              <Button
                                type="button"
                                variant="secondary"
                                className="text-danger hover:text-danger"
                                onClick={() =>
                                  setNestedConfirm({ kind: 'delete_message', messageId: loadedMsg.id })
                                }
                              >
                                Delete
                              </Button>
                            )}
                            {canDeleteTarget && loadedQ && (
                              <Button
                                type="button"
                                variant="secondary"
                                className="text-danger hover:text-danger"
                                onClick={() =>
                                  setNestedConfirm({ kind: 'delete_question', questionId: loadedQ.id })
                                }
                              >
                                Delete
                              </Button>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </TabsContent>
          </Tabs>

          <div className="flex justify-end pt-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(nestedConfirm)}
        title={
          nestedConfirm?.kind === 'ban'
            ? `Ban ${nestedConfirm.person.displayName || nestedConfirm.person.username}?`
            : nestedConfirm?.kind === 'delete_message'
              ? 'Delete this message for everyone?'
              : 'Delete this question for everyone?'
        }
        text={
          nestedConfirm?.kind === 'ban'
            ? 'They cannot come back until you unban them.'
            : nestedConfirm?.kind === 'delete_question'
              ? 'Its votes go too. Its answers stay in the chat.'
              : undefined
        }
        confirmLabel={nestedConfirm?.kind === 'ban' ? 'Ban' : 'Delete'}
        busyLabel={nestedConfirm?.kind === 'ban' ? 'Banning...' : 'Deleting...'}
        destructive
        onConfirm={async () => {
          if (!nestedConfirm) return { ok: true };
          if (nestedConfirm.kind === 'ban') {
            return access.runMemberCommand(
              nestedConfirm.person.userId,
              { action: 'ban' },
              `ban:${nestedConfirm.person.userId}`,
            );
          }
          const res =
            nestedConfirm.kind === 'delete_message'
              ? await onDeleteMessage(nestedConfirm.messageId)
              : await onDeleteQuestion(nestedConfirm.questionId);
          if (res.ok) {
            access.refetchReports();
          }
          return res;
        }}
        onClose={() => setNestedConfirm(null)}
        onAfterCloseFocus={() => reportsPanelRef.current?.focus()}
      />
    </>
  );
};
