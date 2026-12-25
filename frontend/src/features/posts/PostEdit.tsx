import { Link } from 'react-router';
import { Loader2 } from 'lucide-react';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { LoadFailed } from '../progress';
import { PostForm } from './PostForm';
import { MissingPost } from './PostView';
import { usePost } from './state/usePost';

export function PostEdit({ id, userId }: { id: string; userId: string }) {
  const { query, gone, post } = usePost(id);
  if (gone) return <MissingPost />;
  if (query.isPending) {
    return (
      <div role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-fg-muted">
        <Loader2 className="animate-spin" size={20} aria-hidden="true" />
        Loading post.
      </div>
    );
  }
  if (!post) return <LoadFailed message="Try again." isRetrying={query.isFetching} onRetry={() => void query.refetch()} />;
  if (post.notes === null) {
    return (
      <Card className="space-y-4">
        <p>Only its author can edit this post.</p>
        <Link to={`/posts/${post.id}`} className="inline-flex min-h-11 items-center rounded-xl border border-control bg-surface-2 px-4 font-bold hover:bg-surface-2-hover active:bg-surface-2-active">Open post</Link>
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      {query.isError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-danger-tint p-3 text-sm text-danger">
          <span>Could not load this.</span>
          <Button type="button" variant="secondary" disabled={query.isFetching} onClick={() => void query.refetch()}>Try again</Button>
        </div>
      )}
      <PostForm key={id} userId={userId} initialIds={[]} post={post} />
    </div>
  );
}
