import React from 'react';
import type { AdminReport } from '@nexus/contracts';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { FoldedText } from './FoldedText';
import { LookLink } from './LookLink';
import {
  contentStateText,
  formatDate,
  formatDateTime,
  kindText,
  reportActions,
  reportedText,
  REPORT_COMMANDS,
  type ReportAction,
} from './rules';

export type ReportCommand = Exclude<ReportAction, 'look'>;

interface ReportListProps {
  reports: AdminReport[];
  onAction: (report: AdminReport, action: ReportCommand, opener: HTMLElement) => void;
}

const Fact: React.FC<{ term: string; children: React.ReactNode }> = ({ term, children }) => (
  <div>
    <dt className="text-xs text-fg-muted">{term}</dt>
    <dd className="text-sm text-fg [overflow-wrap:anywhere]">{children}</dd>
  </div>
);

export const ReportList: React.FC<ReportListProps> = ({ reports, onAction }) => (
  <>
    {reports.map((report) => {
      const { room } = report;
      const state = contentStateText(report.contentState);
      // The same label in every row: the text tells them apart.
      const subject = (report.content || reportedText(report)).slice(0, 60);
      const buttonProps = (action: ReportCommand) => {
        if (action === 'suspend') {
          return { children: 'Suspend person', 'aria-label': `Suspend person: ${report.reportedUser?.displayName}` };
        }
        if (action === 'closeRoom') {
          return { children: 'Close room', 'aria-label': `Close room ${room?.title}` };
        }
        const { button, subject: verb } = REPORT_COMMANDS[action];
        return { children: button, 'aria-label': `${verb}: ${subject}` };
      };

      return (
        <li key={report.id} className="py-6 first:pt-0 last:pb-0">
          <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-8">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{kindText(report.targetType)}</Badge>
                <time dateTime={report.createdAt} className="text-xs text-fg-muted tabular-nums">
                  {formatDate(report.createdAt)}
                </time>
                {state && <span className="text-xs text-fg-muted">{state}</span>}
              </div>
              {report.content !== null && (
                <div className="space-y-1">
                  <p className="text-xs text-fg-muted">The text when it was reported</p>
                  <FoldedText text={report.content} />
                </div>
              )}
              <p className="text-sm text-fg max-w-prose [overflow-wrap:anywhere]">Reason: {report.reason}</p>
            </div>
            <dl className="min-w-0 space-y-2">
              <Fact term="Reported person">{reportedText(report)}</Fact>
              {room && (
                <Fact term="Room">
                  <span className="flex flex-wrap items-center gap-2">
                    <span>{room.title}</span>
                    {room.visibility === 'private' && <Badge>Private</Badge>}
                    {room.status !== 'active' && <Badge>Closed</Badge>}
                  </span>
                </Fact>
              )}
              {report.group?.name && <Fact term="Group">{report.group.name}</Fact>}
              {report.status !== 'open' && (
                <>
                  <Fact term="Handled by">{report.handledBy?.displayName ?? 'Deleted account'}</Fact>
                  {report.handledAt && <Fact term="When">{formatDateTime(report.handledAt)}</Fact>}
                  {report.note && <Fact term="Note">{report.note}</Fact>}
                </>
              )}
            </dl>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 md:flex md:flex-wrap">
            {reportActions(report).map((action) =>
              action === 'look' ? (
                room && <LookLink key={action} slug={room.slug} title={room.title} />
              ) : (
                <Button
                  key={action}
                  type="button"
                  variant="secondary"
                  onClick={(event) => onAction(report, action, event.currentTarget)}
                  {...buttonProps(action)}
                />
              ),
            )}
          </div>
        </li>
      );
    })}
  </>
);
