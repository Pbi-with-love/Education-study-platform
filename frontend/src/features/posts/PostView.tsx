import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { Cover } from '../../components/ui/cover';
import { PersonLink } from '../../components/ui/person-link';
import { errorText } from '../../lib/errors';
import { formatDateLabel } from '../../lib/date';
import { BOARD_REPORT_PRIVACY_TEXT, uniqueById } from '../board';
import { ActionsMenu, ReportDialog } from '../chat';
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
  const { query, gone, post, takeBackQuote, markHelpful, remove, report } = usePost(id);
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'delete' | 'report' | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const deleted = useRef(false);
  const article = useRef<HTMLElement>(null);
  const [status, setStatus] = useState('');
  const [helpfulError, setHelpfulError] = useState('');
  const [quoteError, setQuoteError] = useState('');
  const [marking, setMarking] = useState(false);
  const markInFlight = useRef(false);
  const moveFocus = useRef(false);
  const [shownVersion, setShownVersion] = useState<number>();
  const helpfulAlert = useRef<HTMLParagraphElement>(null);
  const quoteAlert = useRef<HTMLParagraphElement>(null);
  const covered = post?.isCovered;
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

  useEffect(() => {
    if (!covered) setShownVersion(undefined);
  }, [covered]);
  useEffect(() => {
    if (helpfulError) helpfulAlert.current?.focus();
  }, [helpfulError]);
  useEffect(() => {
    if (quoteError) quoteAlert.current?.focus();
  }, [quoteError]);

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
    setQuoteError(result.gone ? result.message : '');
    await takeBackQuote(noteId, result.ok);
    if (result.ok) {
      setStatus(result.message);
      article.current?.focus();
    }
  }

  async function deleteCurrentPost() {
    const result = await remove();
    if (result.ok) {
      deleted.current = true;
      toast.success('Post deleted.');
      void navigate('/posts?mine=true', { replace: true, state: { focus: true } });
    }
    return result;
  }

  function restoreMenuFocus() {
    if (!deleted.current) trigger.current?.focus();
  }

  if (gone) return <MissingPost />;

  const body = post && (
    <div className="space-y-4">
      <h2 className="text-2xl font-display font-bold [overflow-wrap:anywhere]">{post.title}</h2>
      <p className="text-base max-w-prose whitespace-pre-wrap [overflow-wrap:anywhere]">{post.body}</p>
    </div>
  );
  const count = post ? helpfulText(post.helpfulCount) : '';
  const notes = post && (!post.isCovered || shownVersion === post.version) && (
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
      {quoteError && <p ref={quoteAlert} tabIndex={-1} role="alert" className="rounded-xl bg-danger-tint p-3 text-sm text-danger">{quoteError}</p>}
      {post && (
        <article ref={article} tabIndex={-1} aria-label="Post" className="space-y-4 focus:outline-none">
          <Card className="space-y-4">
            <div className="flex items-center gap-3">
              <PersonAvatar person={post.author} />
              <div className="min-w-0 flex-1">
                <PersonLink userId={post.author.userId} name={post.author.displayName} className="my-0 py-0" />
                <p className="text-xs text-fg-subtle">
                  {formatDateLabel(post.publishedAt)}
                  {post.editedAt && ` · Edited on ${formatDateLabel(post.editedAt)}`}
                </p>
              </div>
              <ActionsMenu label="Options for this post" items={post.notes !== null ? [
                { id: 'edit', label: 'Edit', onSelect: () => void navigate(`/posts/${id}/edit`) },
                { id: 'delete', label: 'Delete post', destructive: true, opensDialog: true, onSelect: (button) => {
                  trigger.current = button;
                  setDialog('delete');
                } },
              ] : [
                { id: 'report', label: 'Report', opensDialog: true, onSelect: (button) => {
                  trigger.current = button;
                  setDialog('report');
                } },
              ]} />
            </div>
            {post.isCovered ? (
              <Cover key={post.version} text="Reported by several people." buttonLabel="Show anyway" onShow={() => setShownVersion(post.version)}>{body}</Cover>
            ) : body}
            {(hasHelpful || count) && (
              <div className="flex flex-wrap items-center gap-3">
                {hasHelpful && <Button type="button" variant="secondary" aria-pressed={post.isMarked}
                  disabled={marking} onClick={() => void toggleHelpful()}>Helpful</Button>}
                {count && <p className="text-xs text-fg-muted">{count}</p>}
              </div>
            )}
            {helpfulError && <p ref={helpfulAlert} tabIndex={-1} role="alert" className="rounded-xl bg-danger-tint p-3 text-sm text-danger">{helpfulError}</p>}
          </Card>
          {notes}
          <ConfirmDialog open={dialog === 'delete'} title="Delete post?"
            text="This erases the post and its helpful marks. Your notes stay in My notes, but the quotes are no longer public."
            confirmLabel="Delete post" busyLabel="Deleting..." onConfirm={deleteCurrentPost}
            onClose={() => setDialog(null)} onAfterCloseFocus={restoreMenuFocus} />
          <ReportDialog open={dialog === 'report'} postId={id} privacyText={BOARD_REPORT_PRIVACY_TEXT}
            target={{ targetType: 'message', targetId: id, title: 'Report this post', previewText: post.isCovered ? 'Reported by several people.' : post.body }}
            onSubmitPost={report} onClose={() => setDialog(null)} onAfterCloseFocus={restoreMenuFocus} />
        </article>
      )}
    </div>
  );
}
