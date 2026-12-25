import React from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { errorText } from '../../lib/errors';
import { LoadFailed } from '../progress';

interface ListFrameProps {
  /** The part of a query result this needs. */
  query: {
    data: unknown;
    error: unknown;
    isError: boolean;
    isFetching: boolean;
    refetch: () => unknown;
  };
  isEmpty: boolean;
  empty: string;
  children: React.ReactNode;
}

/** Loading, failed, empty or the rows of one list, in one card. */
export const ListFrame: React.FC<ListFrameProps> = ({ query, isEmpty, empty, children }) => {
  if (query.data === undefined && query.isError) {
    return (
      <LoadFailed
        message={errorText(query.error)}
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }
  if (query.data === undefined) {
    return (
      <Card className="min-h-32 flex items-center justify-center gap-2 text-sm text-fg-muted">
        <LoaderCircle size={20} className="animate-spin text-primary" aria-hidden="true" />
        <span role="status">Loading...</span>
      </Card>
    );
  }
  return (
    <Card>
      {isEmpty ? (
        <p className="text-sm text-fg-muted">{empty}</p>
      ) : (
        <ul className="divide-y divide-line">{children}</ul>
      )}
    </Card>
  );
};

interface LoadMoreProps {
  hasMore: boolean;
  isBusy: boolean;
  isFailed: boolean;
  onMore: () => void;
}

export const LoadMore: React.FC<LoadMoreProps> = ({ hasMore, isBusy, isFailed, onMore }) => {
  if (!hasMore) return null;
  return (
    <div className="mt-6 flex flex-col items-center gap-3">
      {isFailed && (
        <p role="alert" className="text-sm text-danger">
          Could not load this. Try again.
        </p>
      )}
      <Button type="button" variant="secondary" disabled={isBusy} onClick={onMore}>
        {isBusy && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
        Load more
      </Button>
    </div>
  );
};
