import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Cover } from '../../components/ui/cover';
import { PersonLink } from '../../components/ui/person-link';
import { formatDateLabel } from '../../lib/date';
import { uniqueById } from '../board';
import { PersonAvatar } from '../groups';
import { NoteCard, PublicNoteCard, quoteStateText, type TakeBackResult } from '../notes';
import { LoadFailed } from '../progress';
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
  const { query, gone, post, takeBackQuote } = usePost(id);
  const article = useRef<HTMLElement>(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (post && focus) article.current?.focus();
  }, [Boolean(post), focus]); // Focus on arrival only.

  async function quoteChanged(noteId: string, result: TakeBackResult) {
    await takeBackQuote(noteId, result.ok);
    if (result.ok) {
      setStatus(result.message);
      article.current?.focus();
    }
  }

  if (gone) return <MissingPost />;

  const detail = post && (
    <>
      <Card className="space-y-4">
        <h2 className="text-2xl font-display font-bold [overflow-wrap:anywhere]">{post.title}</h2>
        <p className="text-base max-w-prose whitespace-pre-wrap [overflow-wrap:anywhere]">{post.body}</p>
      </Card>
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
          {post.isCovered ? <Cover text="Reported by several people." buttonLabel="Show anyway">{detail}</Cover> : detail}
        </article>
      )}
    </div>
  );
}
