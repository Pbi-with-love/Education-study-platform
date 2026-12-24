import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Page, PageHeader } from '../components/layout/Page';
import { Button } from '../components/ui/button';
import { useRoom } from '../features/room';
import { SummaryView } from '../features/session-summary';
import { sessionSummaryQueryOptions } from '../services/queries';

export interface SessionSummaryProps {
  sessionId: string;
  hostMessage?: string;
  onBackToRooms: () => void;
  onGoToProfile: () => void;
}

const SessionSummary: React.FC<SessionSummaryProps> = ({
  sessionId,
  hostMessage,
  onBackToRooms,
  onGoToProfile,
}) => {
  const { isLeaving } = useRoom();

  const summaryQuery = useQuery({
    ...sessionSummaryQueryOptions(sessionId),
    enabled: Boolean(sessionId) && !isLeaving,
  });

  const isLoading =
    Boolean(sessionId) &&
    (isLeaving ||
      (!summaryQuery.data && summaryQuery.isFetching) ||
      (!summaryQuery.error && summaryQuery.isPending));

  return (
    <Page>
      <PageHeader
        title="Session Summary"
        action={
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="default" onClick={onBackToRooms}>
              Back to rooms
            </Button>
            <Button type="button" variant="secondary" onClick={onGoToProfile}>
              Go to profile
            </Button>
          </div>
        }
      />

      <SummaryView
        summary={summaryQuery.data?.summary ?? null}
        isLoading={isLoading}
        error={summaryQuery.error}
        hostMessage={hostMessage}
        onRetry={() => void summaryQuery.refetch()}
      />
    </Page>
  );
};

export default SessionSummary;
