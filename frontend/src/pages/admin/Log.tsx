import React from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { PageHeader } from '../../components/layout/Page';
import { ActionLog, ListFrame, LoadMore, uniqueBy } from '../../features/admin';
import { actionsQueryOptions } from '../../services/adminService';

const Log: React.FC = () => {
  const query = useInfiniteQuery(actionsQueryOptions);
  const actions = uniqueBy(query.data?.pages.flatMap((page) => page.actions) ?? [], (a) => a.id);

  return (
    <>
      <PageHeader title="Log" description="Lines that belong to a report about you are not shown." />
      <ListFrame query={query} isEmpty={actions.length === 0} empty="No entries yet.">
        <ActionLog actions={actions} />
      </ListFrame>
      <LoadMore
        hasMore={query.hasNextPage}
        isBusy={query.isFetchingNextPage}
        isFailed={query.isFetchNextPageError}
        onMore={() => void query.fetchNextPage()}
      />
    </>
  );
};

export default Log;
