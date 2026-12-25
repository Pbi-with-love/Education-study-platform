import { Link } from 'react-router';
import type { PostCard } from '@nexus/contracts';
import { Cover } from '../../components/ui/cover';
import { helpfulText } from './rules';

const EXCERPT_LENGTH = 300;

export function PostTeaser({ post, showHelpful = false }: { post: PostCard; showHelpful?: boolean }) {
  const count = helpfulText(post.helpfulCount);
  const body = (
    <div className="space-y-1">
      <Link to={`/posts/${encodeURIComponent(post.id)}`}
        className="inline-flex min-h-11 items-center rounded-lg text-base font-bold text-fg hover:text-primary hover:underline active:text-fg-muted [overflow-wrap:anywhere]">
        {post.title}
      </Link>
      <p className="text-sm text-fg-muted max-w-prose whitespace-pre-wrap [overflow-wrap:anywhere]">
        {[...post.excerpt].length >= EXCERPT_LENGTH ? `${post.excerpt}...` : post.excerpt}
      </p>
    </div>
  );
  return (
    <>
      {post.isCovered ? <Cover text="Reported by several people." buttonLabel="Show anyway">{body}</Cover> : body}
      {showHelpful && count && <p className="text-xs text-fg-muted">{count}</p>}
    </>
  );
}
