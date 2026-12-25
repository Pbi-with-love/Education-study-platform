import { Link, useLocation, useSearchParams } from 'react-router';
import { CommunityNav } from '../components/layout/CommunityNav';
import { Page, PageHeader } from '../components/layout/Page';
import { PostList } from '../features/posts';

export default function Posts() {
  const [search, setSearch] = useSearchParams();
  const { state } = useLocation();

  return (
    <Page>
      <div className="max-w-3xl">
        <CommunityNav />
        <PageHeader title="Posts" description="What people learned, with the words that helped them."
          action={<Link to="/posts/new" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 font-bold text-primary-ink hover:bg-primary-hover active:bg-primary-active">Write a post</Link>} />
        <PostList mine={search.get('mine') === 'true'} onMineChange={(mine) => setSearch(mine ? { mine: 'true' } : {})}
          focus={state?.focus === true} />
      </div>
    </Page>
  );
}
