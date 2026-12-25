import React, { useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminReport } from '@nexus/contracts';
import { PageHeader } from '../../components/layout/Page';
import { ReasonDialog } from '../../components/ui/reason-dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import {
  CLOSE_ROOM,
  CloseRoomDialog,
  hideWarningFor,
  ListFrame,
  LoadMore,
  REPORT_COMMANDS,
  ReportList,
  reportedText,
  suspendCommand,
  SuspendDialog,
  uniqueBy,
  useAdminCommand,
  useDialogTarget,
  useListParams,
  type ReportCommand,
  type TextCommand,
} from '../../features/admin';
import {
  closeRoomAsAdmin,
  handleReport,
  reportsQueryOptions,
  setReportContent,
  suspendUser,
  type ReportStatus,
} from '../../services/adminService';

const STATUSES: { value: ReportStatus; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'dismissed', label: 'Dismissed' },
];

interface Target {
  report: AdminReport;
  action: ReportCommand;
}

const Reports: React.FC = () => {
  const [params, setList] = useListParams();
  const status = STATUSES.find((s) => s.value === params.get('status'))?.value ?? 'open';
  const queryClient = useQueryClient();
  const options = reportsQueryOptions(status);
  const query = useInfiniteQuery(options);
  const reports = uniqueBy(query.data?.pages.flatMap((page) => page.reports) ?? [], (r) => r.id);
  const run = useAdminCommand();
  // Held by value: a reload under the dialog changes nothing in it.
  const dialog = useDialogTarget<Target>();
  const report = dialog.target?.report ?? null;
  const action = dialog.target?.action;
  // Each dialog keeps its own kind while it fades.
  const [textCommand, setTextCommand] = useState<TextCommand>('resolve');
  const command = REPORT_COMMANDS[textCommand];

  const handleAction = (target: AdminReport, next: ReportCommand, opener: HTMLElement) => {
    if (next !== 'suspend' && next !== 'closeRoom') setTextCommand(next);
    dialog.show({ report: target, action: next }, opener);
  };

  const handleMore = async () => {
    const result = await query.fetchNextPage();
    const code = (result.error as { code?: string } | null)?.code;
    // The last report I have was deleted: the list starts again from the top.
    if (code === 'REPORT_NOT_FOUND') await queryClient.resetQueries({ queryKey: options.queryKey });
  };

  const submitText = (reason: string) => {
    const id = report?.id ?? '';
    const request =
      textCommand === 'hide' || textCommand === 'restore'
        ? () => setReportContent(id, textCommand === 'hide', reason)
        : () => handleReport(id, textCommand === 'resolve' ? 'resolved' : 'dismissed', reason);
    return run(request, command.command);
  };

  return (
    <>
      <PageHeader title="Reports" description="Reports about you are not shown here. Nobody sees who sent a report." />
      <Tabs value={status} onValueChange={(value) => setList({ status: value === 'open' ? undefined : value })}>
        <TabsList className="w-full sm:w-auto sm:self-start" aria-label="Which reports">
          {STATUSES.map(({ value, label }) => (
            <TabsTrigger key={value} value={value} className="px-3 sm:px-4">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={status} className="mt-4">
          <ListFrame query={query} isEmpty={reports.length === 0} empty={`No ${status} reports.`}>
            <ReportList reports={reports} onAction={handleAction} />
          </ListFrame>
          <LoadMore
            hasMore={query.hasNextPage}
            isBusy={query.isFetchingNextPage}
            isFailed={query.isFetchNextPageError}
            onMore={() => void handleMore()}
          />
        </TabsContent>
      </Tabs>

      <ReasonDialog
        open={dialog.open && action !== 'suspend' && action !== 'closeRoom'}
        title={command.title}
        text={(() => {
          const warning = textCommand === 'hide' ? hideWarningFor(report?.targetType) : null;
          return warning ? [...command.text, warning] : command.text;
        })()}
        label={command.label}
        confirmLabel={command.confirmLabel}
        busyLabel={command.busyLabel}
        destructive={command.destructive}
        onSubmit={submitText}
        onClose={dialog.close}
        onAfterCloseFocus={dialog.restoreFocus}
      >
        {report && (
          <p className="rounded-xl bg-surface-2 p-3 text-sm text-fg line-clamp-4 [overflow-wrap:anywhere]">
            {report.content ?? reportedText(report)}
          </p>
        )}
      </ReasonDialog>
      <SuspendDialog
        open={dialog.open && action === 'suspend'}
        person={report?.reportedUser ?? null}
        isChange={false}
        onClose={dialog.close}
        onAfterCloseFocus={dialog.restoreFocus}
        onSubmit={(until, reason) => {
          const person = report?.reportedUser;
          if (!report || !person) return Promise.resolve(null);
          return run(
            () => suspendUser(person.userId, { until, reason, reportId: report.id }),
            suspendCommand(person.displayName, false),
          );
        }}
      />
      <CloseRoomDialog
        open={dialog.open && action === 'closeRoom'}
        room={report?.room ?? null}
        onClose={dialog.close}
        onAfterCloseFocus={dialog.restoreFocus}
        onSubmit={(roomId, reason) => run(() => closeRoomAsAdmin(roomId, reason), CLOSE_ROOM)}
      />
    </>
  );
};

export default Reports;
