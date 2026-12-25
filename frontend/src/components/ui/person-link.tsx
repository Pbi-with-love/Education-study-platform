import { Link, useInRouterContext } from 'react-router';
import { cn } from '../../lib/utils';

/**
 * A name that leads to the person's page; a deleted user is plain text. The link is 44 px high but
 * takes only the room of its text, so give it `my-0 py-0` where two links would sit under each other.
 */
export function PersonLink({
  userId,
  name,
  className,
}: {
  userId: string | null | undefined;
  name: string;
  className?: string;
}) {
  const routed = useInRouterContext();
  if (!userId || !routed) return <span className={className}>{name}</span>;
  return (
    <Link
      to={`/people/${encodeURIComponent(userId)}`}
      title={name}
      className={cn(
        '-my-3 inline-flex min-h-11 max-w-full py-3 items-center rounded-lg font-bold text-fg hover:text-primary hover:underline active:text-fg-muted',
        className,
      )}
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
    </Link>
  );
}
