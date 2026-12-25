import { useSearchParams } from 'react-router';
import { Page, PageHeader } from '../components/layout/Page';
import { PostForm } from '../features/posts';

export default function PostEditor({ userId }: { userId: string }) {
  const [search] = useSearchParams();
  const note = search.get('note');
  return (
    <Page>
      <div className="max-w-3xl">
        <PageHeader title="Write a post" />
        <PostForm key={userId} userId={userId} initialIds={note ? [note] : []} />
      </div>
    </Page>
  );
}
