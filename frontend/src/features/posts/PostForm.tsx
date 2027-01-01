import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { Post } from '@nexus/contracts';
import { toast } from 'sonner';
import { useNavigate } from 'react-router';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { uniqueById } from '../board';
import { clearPostDraft, onDraftPublished, readPostDraft, writePostDraft } from './draft';
import { MissingPost } from './PostView';
import { NotePicker } from './NotePicker';
import { joinNames, noteChoiceReason, postChanges, postErrorCode, postFormError, postTextLength, quotedNames } from './rules';
import { useNoteChoice } from './state/useNoteChoice';
import { useWritePost } from './state/usePost';

export function PostForm({ userId, initialIds, post }: { userId: string; initialIds: string[]; post?: Post }) {
  const navigate = useNavigate();
  const { publish, edit } = useWritePost();
  const [base] = useState(() => ({ title: post?.title ?? '', body: post?.body ?? '', noteIds: post?.notes?.map((note) => note.id) ?? [] }));
  const [restored] = useState(() => post ? null : readPostDraft(userId));
  const [kept, setKept] = useState(Boolean(restored));
  const [draftIds] = useState(() => [...new Set([...initialIds, ...(restored?.noteIds ?? [])])].slice(0, 10));
  const choice = useNoteChoice(post ? base.noteIds : draftIds, post?.notes ?? undefined);
  const [title, setTitle] = useState(restored?.title ?? base.title);
  const [body, setBody] = useState(restored?.body ?? base.body);
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const alert = useRef<HTMLParagraphElement>(null);
  const titleField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (error) alert.current?.focus();
  }, [error]);

  useEffect(() => {
    if (!post) writePostDraft(userId, { title, body, noteIds: choice.ids });
  }, [post, userId, title, body, choice.ids]);

  function empty() {
    setKept(false);
    setTitle('');
    setBody('');
    setError('');
    choice.reset();
  }

  function discard() {
    clearPostDraft(userId);
    empty();
    titleField.current?.focus();
  }

  // empty() only calls state setters, so the first one serves.
  // A layout effect: a passive one runs after the form is on screen, and an answer in between was lost.
  useLayoutEffect(() => {
    if (post) return;
    const stop = onDraftPublished(empty);
    // Published between the first render and here, when nobody was listening yet.
    if (restored && !readPostDraft(userId)) empty();
    return stop;
  }, []);

  const titleLength = postTextLength(title);
  const bodyLength = postTextLength(body);
  const attached = post?.notes ?? [];
  const attachedIds = attached.map((note) => note.id);
  const notes = uniqueById([...attached, ...choice.notes]);
  const ids = choice.ids;
  const selected = notes.filter((note) => ids.includes(note.id));
  const added = selected.filter((note) => !attachedIds.includes(note.id));
  const names = quotedNames(added, userId);
  const changes = postChanges({ ...base, noteIds: attachedIds }, { title, body, noteIds: ids });
  const reask = post && (changes.title !== undefined || changes.body !== undefined)
    ? quotedNames(attached.filter((note) => ids.includes(note.id) && note.publicStatus === 'agreed'), userId)
    : [];
  const removed = attachedIds.some((id) => !ids.includes(id));
  const invalid = !titleLength || titleLength > 120 || !bodyLength || bodyLength > 10000
    || choice.looking || (!post && (choice.query.isPending || !ids.length))
    || added.some((note) => Boolean(noteChoiceReason(note, post?.id)))
    || Boolean(post && (Object.keys(changes).length === 0 || changes.noteIds?.length === 0));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || invalid) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    const openedAt = window.history.state?.key;
    const pathname = window.location.pathname;
    try {
      const saved = post
        ? await edit(post.id, changes)
        : await publish({ title: title.trim(), body: body.trim(), noteIds: ids });
      const asked = quotedNames(saved.notes?.filter((note) => note.publicStatus === 'asked') ?? [], userId).length;
      const published = asked ? `Published. ${asked} ${asked === 1 ? 'person was' : 'people were'} asked.` : 'Published.';
      if (!post) clearPostDraft(userId, { title, body, noteIds: ids });
      toast.success(post ? 'Saved.' : published);
      if (mounted.current && window.location.pathname === pathname && window.history.state?.key === openedAt) {
        void navigate(`/posts/${saved.id}`, { replace: true, state: { focus: true } });
      }
    } catch (failure) {
      if (!mounted.current) return;
      if (post && postErrorCode(failure) === 'POST_NOT_FOUND') setGone(true);
      else setError(postFormError(failure, Boolean(post)));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  if (gone) return <MissingPost />;

  return (
    <Card>
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        {kept && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-2 p-3">
            <p role="status" className="text-sm text-fg-muted">We kept your unsaved text.</p>
            <Button type="button" variant="secondary" disabled={busy} onClick={discard}>Discard</Button>
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="post-title">Title</Label>
          <Input ref={titleField} id="post-title" value={title} onChange={(event) => setTitle(event.target.value)} disabled={busy}
            aria-invalid={titleLength > 120} aria-describedby="post-title-count" />
          <p id="post-title-count" className={titleLength > 120 ? 'text-sm text-danger' : 'text-sm text-fg-muted'}>
            {titleLength} of 120{titleLength > 120 ? '. Use at most 120 characters.' : ''}
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="post-body">Text</Label>
          <Textarea id="post-body" rows={12} value={body} onChange={(event) => setBody(event.target.value)} disabled={busy}
            aria-invalid={bodyLength > 10000} aria-describedby="post-body-count post-body-help" />
          <p id="post-body-count" className={bodyLength > 10000 ? 'text-sm text-danger' : 'text-sm text-fg-muted'}>
            {bodyLength} of 10,000{bodyLength > 10000 ? '. Use at most 10,000 characters.' : ''}
          </p>
          <div id="post-body-help" className="space-y-1 text-sm text-fg-muted">
            <p>Quote people through notes, not in your own text. Then they are asked.</p>
            <p>Plain text: it shows exactly as you type it.</p>
          </div>
        </div>
        <NotePicker choice={choice} notes={notes} postId={post?.id} disabled={busy} />
        {!post && <p className="text-sm text-fg-muted">Everyone signed in to Nexus can read this at once, with your name.</p>}
        {removed && <p className="text-sm text-fg-muted">Quotes you take out leave the post.</p>}
        {post && changes.noteIds?.length === 0 && <p className="text-sm text-fg-muted">Keep at least one note in the post.</p>}
        {reask.length > 0 && <p className="text-sm text-fg-muted [overflow-wrap:anywhere]">
          {joinNames(reask)} will be asked again. Their words are hidden from the post until they agree.
        </p>}
        {names.length > 0 && (
          <p className="text-sm text-fg-muted [overflow-wrap:anywhere]">
            {joinNames(names)} {names.length === 1 ? 'is' : 'are'} asked first. Their words show up when they agree.
          </p>
        )}
        {error && <p role="alert" ref={alert} tabIndex={-1} className="rounded-xl bg-danger-tint p-3 text-sm text-danger">{error}</p>}
        <Button type="submit" disabled={busy || invalid} className="w-full sm:w-auto">
          {post ? (busy ? 'Saving...' : reask.length ? 'Save and ask again' : 'Save') : busy ? 'Publishing...' : 'Publish'}
        </Button>
      </form>
    </Card>
  );
}
