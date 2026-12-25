import React, { useEffect, useRef, useState } from 'react';
import type { Group, GroupMessage, GroupRole, RoomReportsResponse } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { ConfirmDialog, type ConfirmResult } from '../../components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { PersonAvatar } from './PersonAvatar';
import { formatDay, memberActions } from './rules';

type ReportItem = RoomReportsResponse['reports'][number];

interface GroupReportsDialogProps {
  open: boolean;
  group: Group;
  myUserId: string;
  role: GroupRole;
  messages: readonly GroupMessage[];
  reports: readonly ReportItem[];
  isLoading: boolean;
  error: string;
  onRetry: () => void;
  onDeleteMessage: (messageId: string) => Promise<ConfirmResult>;
  onRemoveMember: (userId: string) => Promise<ConfirmResult>;
  onClose: () => void;
  onAfterCloseFocus?: () => void;
}

type NestedConfirm =
  | { kind: 'delete_message'; messageId: string }
  | { kind: 'remove_member'; userId: string; displayName: string }
  | null;

export const GroupReportsDialog: React.FC<GroupReportsDialogProps> = ({
  open,
  group,
  myUserId,
  role,
  messages,
  reports,
  isLoading,
  error,
  onRetry,
  onDeleteMessage,
  onRemoveMember,
  onClose,
  onAfterCloseFocus,
}) => {
  const [nestedConfirm, setNestedConfirm] = useState<NestedConfirm>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const messageIds = new Set(messages.map((m) => m.id));

  useEffect(() => {
    if (!open) {
      setNestedConfirm(null);
    }
  }, [open]);

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
        <DialogContent
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (onAfterCloseFocus) {
              event.preventDefault();
              onAfterCloseFocus();
            }
          }}
        >
          <DialogTitle>Reports</DialogTitle>
          <p className="text-xs text-fg-muted">Reports do not show who sent them.</p>

          {isLoading ? (
            <p className="py-2 text-sm text-fg-muted">Loading...</p>
          ) : error ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-xl bg-danger-tint px-4 py-3 text-sm text-danger"
            >
              <span>{error}</span>
              <Button type="button" variant="secondary" onClick={onRetry}>
                Try again
              </Button>
            </div>
          ) : reports.length === 0 ? (
            <p className="py-2 text-sm text-fg-muted">No reports.</p>
          ) : (
            <ul ref={listRef} tabIndex={-1} className="divide-y divide-line focus:outline-none">
              {reports.map((report) => {
                const person = report.reportedUser;
                const targetMember = person
                  ? group.members.find((m) => m.userId === person.userId)
                  : undefined;
                const canDelete =
                  report.targetType === 'message' && messageIds.has(report.targetId);
                const canRemove = Boolean(
                  person &&
                    targetMember &&
                    memberActions(role, targetMember.role, targetMember.userId === myUserId).includes(
                      'remove',
                    ),
                );

                return (
                  <li key={report.id} className="space-y-2 py-4 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="neutral">
                        {report.targetType === 'message' ? 'Message' : 'Member'}
                      </Badge>
                      <span className="text-xs text-fg-muted">{formatDay(report.createdAt)}</span>
                    </div>

                    {report.content && (
                      <p className="rounded-xl bg-surface-2 p-3 text-sm text-fg whitespace-pre-wrap break-words">
                        {report.content}
                      </p>
                    )}

                    <p className="text-sm text-fg-muted break-words">Reason: {report.reason}</p>

                    {person ? (
                      <div className="flex min-w-0 items-center gap-2">
                        <PersonAvatar person={person} />
                        <span className="truncate text-sm font-bold text-fg">
                          {person.displayName}
                        </span>
                      </div>
                    ) : (
                      <p className="text-xs text-fg-muted">Deleted user</p>
                    )}

                    {(canDelete || canRemove) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {canDelete && (
                          <Button
                            type="button"
                            variant="secondary"
                            className="text-danger enabled:hover:text-danger"
                            onClick={() =>
                              setNestedConfirm({
                                kind: 'delete_message',
                                messageId: report.targetId,
                              })
                            }
                          >
                            Delete
                          </Button>
                        )}
                        {canRemove && person && (
                          <Button
                            type="button"
                            variant="secondary"
                            className="text-danger enabled:hover:text-danger"
                            onClick={() =>
                              setNestedConfirm({
                                kind: 'remove_member',
                                userId: person.userId,
                                displayName: person.displayName,
                              })
                            }
                          >
                            Remove from group
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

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
          nestedConfirm?.kind === 'remove_member'
            ? `Remove ${nestedConfirm.displayName} from the group?`
            : 'Delete this message for everyone?'
        }
        text={
          nestedConfirm?.kind === 'remove_member'
            ? 'They leave the group and its room at once. The invite link stops working.'
            : undefined
        }
        confirmLabel={nestedConfirm?.kind === 'remove_member' ? 'Remove from group' : 'Delete'}
        busyLabel={nestedConfirm?.kind === 'remove_member' ? 'Removing...' : 'Deleting...'}
        destructive
        onConfirm={async () => {
          if (!nestedConfirm) return { ok: true };
          if (nestedConfirm.kind === 'remove_member') {
            return onRemoveMember(nestedConfirm.userId);
          }
          return onDeleteMessage(nestedConfirm.messageId);
        }}
        onClose={() => setNestedConfirm(null)}
        onAfterCloseFocus={() => listRef.current?.focus()}
      />
    </>
  );
};
