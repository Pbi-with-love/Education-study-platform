import { useEffect, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { NotePicker } from './NotePicker';
import { joinNames, noteChoiceReason, postFormError, postTextLength, quotedNames } from './rules';
import { useNoteChoice } from './state/useNoteChoice';
import { usePublishPost } from './state/usePost';

export function PostForm({ userId, initialIds }: { userId: string; initialIds: string[] }) {
  const navigate = useNavigate();
  const publish = usePublishPost();
  const choice = useNoteChoice(initialIds);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const alert = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (error) alert.current?.focus();
  }, [error]);

  const titleLength = postTextLength(title);
  const bodyLength = postTextLength(body);
  const selected = choice.notes.filter((note) => choice.ids.includes(note.id));
  const names = quotedNames(selected, userId);
  const invalid = !titleLength || titleLength > 120 || !bodyLength || bodyLength > 10000
    || choice.looking || choice.query.isPending || !choice.ids.length
    || selected.some((note) => Boolean(noteChoiceReason(note)));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || invalid) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const post = await publish({ title: title.trim(), body: body.trim(), noteIds: choice.ids });
      const asked = quotedNames(post.notes?.filter((note) => note.publicStatus === 'asked') ?? [], userId).length;
      toast.success(asked ? `Published. ${asked} ${asked === 1 ? 'person was' : 'people were'} asked.` : 'Published.');
      if (mounted.current) void navigate(`/posts/${post.id}`, { replace: true, state: { focus: true } });
    } catch (failure) {
      if (mounted.current) setError(postFormError(failure));
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <Card>
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <div className="space-y-2">
          <Label htmlFor="post-title">Title</Label>
          <Input id="post-title" value={title} onChange={(event) => setTitle(event.target.value)} disabled={busy}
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
        <NotePicker choice={choice} disabled={busy} />
        <p className="text-sm text-fg-muted">Everyone signed in to Nexus can read this at once, with your name.</p>
        {names.length > 0 && (
          <p className="text-sm text-fg-muted [overflow-wrap:anywhere]">
            {joinNames(names)} {names.length === 1 ? 'is' : 'are'} asked first. Their words show up when they agree.
          </p>
        )}
        {error && <p role="alert" ref={alert} tabIndex={-1} className="rounded-xl bg-danger-tint p-3 text-sm text-danger">{error}</p>}
        <Button type="submit" disabled={busy || invalid} className="w-full sm:w-auto">
          {busy ? 'Publishing...' : 'Publish'}
        </Button>
      </form>
    </Card>
  );
}
