import { Card } from '../../components/ui/card';
import { errorText } from '../../lib/errors';
import { LoadFailed } from '../progress';
import { FeedItem } from './FeedItem';
import { LoadMore, RowsSkeleton } from './parts';
import { feedText } from './rules';
import { useFeed } from './state/useFeed';
import { useLeavingRows } from './state/useLeavingRows';

export function Feed({ myUserId }: { myUserId: string }) {
  const { query, items, reloadAll } = useFeed();
  // A note that was taken back leaves the feed: the focus must not be lost with it.
  const rows = useLeavingRows(items.map((item) => item.id));

  if (!query.data) {
    return query.isError ? (
      <LoadFailed
        message={errorText(query.error)}
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    ) : (
      <RowsSkeleton label="Loading the feed." />
    );
  }

  const shown = items.flatMap((item) => {
    const text = feedText(item);
    return text ? [{ item, text }] : [];
  });

  return (
    <div ref={rows.panelRef} tabIndex={-1} data-people-panel className="space-y-4 rounded-2xl">
      {shown.length === 0 && !query.hasNextPage ? (
        <Card>
          <p className="text-sm text-fg-muted max-w-prose">
            Nothing here yet. What the people you follow share shows up here. Open a name in a
            room, a group or a public note to follow someone.
          </p>
        </Card>
      ) : (
        shown.map(({ item, text }) => (
          <div key={item.id} data-row>
            <FeedItem
              item={item}
              text={text}
              myUserId={myUserId}
              onChanged={() => {
                rows.expect(item.id, '');
                return reloadAll();
              }}
            />
          </div>
        ))
      )}
      {query.isFetchNextPageError ? (
        <LoadFailed
          message={errorText(query.error)}
          onRetry={() => void query.fetchNextPage()}
          isRetrying={query.isFetchingNextPage}
        />
      ) : (
        query.hasNextPage && (
          <LoadMore busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()} />
        )
      )}
    </div>
  );
}
