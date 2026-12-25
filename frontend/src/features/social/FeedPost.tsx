import { Cover } from '../../components/ui/cover';
import type { FeedPostCard } from './rules';

const EXCERPT_LENGTH = 300;

/** Title and excerpt as plain text. A post has no page yet. */
export function FeedPost({ post }: { post: FeedPostCard }) {
  const body = (
    <div className="space-y-1">
      <p className="text-base font-bold text-fg [overflow-wrap:anywhere]">{post.title}</p>
      <p className="text-sm text-fg-muted max-w-prose whitespace-pre-wrap [overflow-wrap:anywhere]">
        {post.excerpt.length >= EXCERPT_LENGTH ? `${post.excerpt}...` : post.excerpt}
      </p>
    </div>
  );
  return post.isCovered ? (
    <Cover text="Reported by several people." buttonLabel="Show anyway">
      {body}
    </Cover>
  ) : (
    body
  );
}
