import { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import type { PostCard } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { PersonLink } from '../../components/ui/person-link';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { PersonAvatar } from '../groups';
import { formatRelativeTime } from '../notifications';
import { LoadFailed } from '../progress';
import { PostTeaser } from './PostTeaser';
import { usePostLists } from './state/usePostLists';

function PostCards({ posts }: { posts: PostCard[] }) {
  return (
    <div className="space-y-4 md:space-y-6">
      {posts.map((post) => {
        const time = formatRelativeTime(post.publishedAt);
        return (
          <Card key={post.id} className="space-y-3">
            <div className="flex items-center gap-3">
              <PersonAvatar person={post.author} />
              <div className="min-w-0">
                <PersonLink userId={post.author.userId} name={post.author.displayName} className="my-0 py-0" />
                <p className="text-xs text-fg-subtle">
                  <time dateTime={post.publishedAt} title={time.title}>{time.label}</time>
                  {post.editedAt && ' · Edited'}
                </p>
              </div>
            </div>
            <PostTeaser post={post} showHelpful />
          </Card>
        );
      })}
    </div>
  );
}

function LoadingPosts() {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-fg-muted">
      <Loader2 className="animate-spin" size={20} aria-hidden="true" />
      Loading posts.
    </div>
  );
}

function ReloadFailed({ retry, busy }: { retry: () => void; busy: boolean }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-danger-tint p-3 text-sm text-danger">
      <span>Could not load this.</span>
      <Button type="button" variant="secondary" disabled={busy} onClick={retry}>Try again</Button>
    </div>
  );
}

export function PostList({ mine, onMineChange, focus }: { mine: boolean; onMineChange: (mine: boolean) => void; focus: boolean }) {
  const { newest, notable, newestPosts, notablePosts } = usePostLists(mine);
  const region = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focus) region.current?.focus();
  }, [focus]);

  return (
    <div ref={region} tabIndex={-1} role="region" aria-label="Posts" className="space-y-8 focus:outline-none">
      {!mine && (notable.isPending ? <LoadingPosts /> : (
        notable.isError && !notable.data ? (
          <LoadFailed message="Try again." isRetrying={notable.isFetching} onRetry={() => void notable.refetch()} />
        ) : notablePosts.length > 0 ? (
          <section aria-labelledby="notable-posts" className="space-y-4">
            <h3 id="notable-posts" className="text-xl font-display font-bold">Notable this week</h3>
            <p className="text-sm text-fg-muted">Published in the last 7 days and marked helpful by at least 5 people. One post per author.</p>
            {notable.isError && <ReloadFailed busy={notable.isFetching} retry={() => void notable.refetch()} />}
            <PostCards posts={notablePosts} />
          </section>
        ) : (
          <Card><p className="text-sm text-fg-muted">No post is notable this week. It takes 5 people who mark it as helpful within 7 days.</p></Card>
        )
      ))}
      <section aria-labelledby="newest-posts" className="space-y-4">
        <h3 id="newest-posts" className="text-xl font-display font-bold">Newest</h3>
        <Tabs value={mine ? 'mine' : 'all'} activationMode="manual" onValueChange={(value) => onMineChange(value === 'mine')}>
          <TabsList aria-label="Newest posts" className="w-full sm:max-w-xs">
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="mine">Mine</TabsTrigger>
          </TabsList>
          <TabsContent value={mine ? 'mine' : 'all'} className="pt-4 space-y-4">
            {newest.isPending && <LoadingPosts />}
            {newest.isError && !newest.data && (
              <LoadFailed message="Try again." isRetrying={newest.isFetching} onRetry={() => void newest.refetch()} />
            )}
            {newest.isError && newest.data && !newest.isFetchNextPageError && (
              <ReloadFailed busy={newest.isFetching} retry={() => void newest.refetch()} />
            )}
            {newestPosts.length > 0 && <PostCards posts={newestPosts} />}
            {newest.data && newestPosts.length === 0 && (
              <Card><p className="text-sm text-fg-muted">{mine
                ? 'You have not written a post yet.'
                : 'No posts yet. Pin messages that helped you, then write a post around them.'}</p></Card>
            )}
            {newest.isFetchNextPageError ? (
              <LoadFailed message="Try again." isRetrying={newest.isFetching} onRetry={() => void newest.fetchNextPage()} />
            ) : newest.hasNextPage && (
              <Button type="button" variant="secondary" disabled={newest.isFetching} onClick={() => void newest.fetchNextPage()}>
                {newest.isFetchingNextPage ? 'Loading...' : 'Load more'}
              </Button>
            )}
          </TabsContent>
        </Tabs>
      </section>
    </div>
  );
}
