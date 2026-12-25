import { useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { Page, PageHeader } from '../components/layout/Page';
import { PostEdit, PostForm } from '../features/posts';

export default function PostEditor({ userId }: { userId: string }) {
  const { id } = useParams();
  const [search, setSearch] = useSearchParams();
  const note = search.get('note');
  useEffect(() => {
    if (id || !search.has('note')) return;
    const next = new URLSearchParams(search);
    next.delete('note');
    setSearch(next, { replace: true });
  }, [id, search, setSearch]);
  return (
    <Page>
      <div className="max-w-3xl">
        <PageHeader title={id ? 'Edit post' : 'Write a post'} />
        {id ? <PostEdit key={id} id={id} userId={userId} /> : (
          <PostForm key={userId} userId={userId} initialIds={note ? [note] : []} />
        )}
      </div>
    </Page>
  );
}
