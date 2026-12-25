import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Cover } from '../../components/ui/cover';
import { PersonLink } from '../../components/ui/person-link';
import { errorText } from '../../lib/errors';
import { formatDateLabel } from '../../lib/date';
import { uniqueById } from '../board';
import { PersonAvatar } from '../groups';
import { NoteCard, PublicNoteCard, quoteStateText, type TakeBackResult } from '../notes';
import { LoadFailed } from '../progress';
import { helpfulText } from './rules';
import { usePost } from './state/usePost';

export function BackToPosts() {
  return (
    <Link to="/posts" className="inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-bold text-fg-muted hover:text-primary active:bg-surface-2">
      <ArrowLeft size={20} aria-hidden="true" />
      Back to posts
    </Link>
  );
}

export function MissingPost() {
  return (
    <Card className="space-y-4">
      <p>We could not find this post.</p>
      <BackToPosts />
    </Card>
  );
}

export function PostView({ id, userId, focus }: { id: string; userId: string; focus: boolean }) {
  const { query, gone, post, takeBackQuote, markHelpful } = usePost(id);
  const article = useRef<HTMLElement>(null);
  const [status, setStatus] = useState('');
  const [helpfulError, setHelpfulError] = useState('');
  const [marking, setMarking] = useState(false);
  const markInFlight = useRef(false);
  const moveFocus = useRef(false);
  const [shown, setShown] = useState(false);
  const hasPost = Boolean(post);
  const hasHelpful = Boolean(post?.canMark || post?.isMarked);

  useEffect(() => {
    if (hasPost && focus) article.current?.focus();
  }, [hasPost, focus]);

  useEffect(() => {
    if (moveFocus.current && !hasHelpful) {
      moveFocus.current = false;
      article.current?.focus();
    }
  }, [hasHelpful, marking]);

  async function toggleHelpful() {
    if (!post || markInFlight.current) return;
    markInFlight.current = true;
    setMarking(true);
    setStatus('');
    setHelpfulError('');
    try {
      const result = await markHelpful(!post.isMarked);
      moveFocus.current = !result.isMarked;
      if (result.isMarked && !result.isCounted) {
        setStatus('Thanks. Your account is less than 7 days old, so this mark is not counted.');
      }
    } catch (error) {
      setHelpfulError(errorText(error, {
        INVALID_TARGET: "You can't mark this post.",
        RATE_LIMITED: 'You marked 30 posts in 24 hours. Try again later.',
      }));
    } finally {
      markInFlight.current = false;
      setMarking(false);
    }
  }

  async function quoteChanged(noteId: string, result: TakeBackResult) {
    await takeBackQuote(noteId, result.ok);
    if (result.ok) {
      setStatus(result.message);
      article.current?.focus();
    }
  }

  if (gone) return <MissingPost />;

  const body = post && (
    <div className="space-y-4">
      <h2 className="text-2xl font-display font-bold [overflow-wrap:anywhere]">{post.title}</h2>
      <p className="text-base max-w-prose whitespace-pre-wrap [overflow-wrap:anywhere]">{post.body}</p>
    </div>
  );
  const count = post ? helpfulText(post.helpfulCount) : '';
  const notes = post && (!post.isCovered || shown) && (
    <>
      {post.notes !== null ? (
        <section className="space-y-4" aria-labelledby="post-notes">
          <h3 id="post-notes" className="text-xl font-display font-bold">Notes in this post</h3>
          {uniqueById(post.notes).map((note) => (
            <NoteCard key={note.id} noteId={note.id} body={note.body} saidAt={note.saidAt}
              contributor={note.contributor} status={quoteStateText(note)} />
          ))}
        </section>
      ) : post.quotes.length > 0 && (
        <section className="space-y-4" aria-labelledby="post-quotes">
          <h3 id="post-quotes" className="text-xl font-display font-bold">Quotes</h3>
          {uniqueById(post.quotes).map((note) => (
            <PublicNoteCard key={note.id} note={note} myUserId={userId} showPinner={false}
              onChanged={(result) => quoteChanged(note.id, result)} />
          ))}
        </section>
      )}
    </>
  );

  return (
    <div className="space-y-4">
      <BackToPosts />
      {query.isPending && (
        <div role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-fg-muted">
          <Loader2 size={20} className="animate-spin" aria-hidden="true" />
          Loading post.
        </div>
      )}
      {query.isError && (post ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-danger-tint p-3 text-sm text-danger">
          <span>Could not load this.</span>
          <Button type="button" variant="secondary" disabled={query.isFetching} onClick={() => void query.refetch()}>Try again</Button>
        </div>
      ) : <LoadFailed message="Try again." isRetrying={query.isFetching} onRetry={() => void query.refetch()} />)}
      {status && <p role="status" className="text-sm text-fg-muted">{status}</p>}
      {post && (
        <article ref={article} tabIndex={-1} aria-label="Post" className="space-y-4 focus:outline-none">
          <Card className="space-y-4">
            <div className="flex items-center gap-3">
              <PersonAvatar person={post.author} />
              <div className="min-w-0">
                <PersonLink userId={post.author.userId} name={post.author.displayName} className="my-0 py-0" />
                <p className="text-xs text-fg-subtle">
                  {formatDateLabel(post.publishedAt)}
                  {post.editedAt && ` · Edited on ${formatDateLabel(post.editedAt)}`}
                </p>
              </div>
            </div>
            {post.isCovered ? (
              <Cover text="Reported by several people." buttonLabel="Show anyway" onShow={() => setShown(true)}>{body}</Cover>
            ) : body}
            {(hasHelpful || count) && (
              <div className="flex flex-wrap items-center gap-3">
                {hasHelpful && <Button type="button" variant="secondary" aria-pressed={post.isMarked}
                  disabled={marking} onClick={() => void toggleHelpful()}>Helpful</Button>}
                {count && <p className="text-xs text-fg-muted">{count}</p>}
              </div>
            )}
            {helpfulError && <p role="alert" className="rounded-xl bg-danger-tint p-3 text-sm text-danger">{helpfulError}</p>}
          </Card>
          {notes}
        </article>
      )}
    </div>
  );
}
