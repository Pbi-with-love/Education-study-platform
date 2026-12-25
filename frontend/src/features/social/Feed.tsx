import { Card } from '../../components/ui/card';
import { errorText } from '../../lib/errors';
import { LoadFailed } from '../progress';
import { FeedItem } from './FeedItem';
import { LoadMore, RowsSkeleton } from './parts';
import { feedText } from './rules';
import { useFeed } from './state/useFeed';

export function Feed({ myUserId }: { myUserId: string }) {
  const { query, items, reloadAll } = useFeed();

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
    <div className="space-y-4">
      {shown.length === 0 && !query.hasNextPage ? (
        <Card>
          <p className="text-sm text-fg-muted max-w-prose">
            Nothing here yet. What the people you follow share shows up here. Open a name in a
            room, a group or a public note to follow someone.
          </p>
        </Card>
      ) : (
        shown.map(({ item, text }) => (
          <FeedItem key={item.id} item={item} text={text} myUserId={myUserId} onChanged={reloadAll} />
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
