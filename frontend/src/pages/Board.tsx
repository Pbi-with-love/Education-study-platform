import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { CommunityNav } from '../components/layout/CommunityNav';
import { Page, PageHeader } from '../components/layout/Page';
import { BoardList } from '../features/board';

export default function Board() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const topicId = searchParams.get('topicId') ?? undefined;
  const unanswered = searchParams.get('unanswered') === 'true';
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    const raw = (location.state as { statusMessage?: unknown } | null)?.statusMessage;
    if (typeof raw === 'string' && raw) {
      setStatusMessage(raw);
      void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  const handleFiltersChange = useCallback(
    (next: { topicId?: string; unanswered?: boolean }, options?: { replace?: boolean }) => {
      const params = new URLSearchParams();
      if (next.topicId) params.set('topicId', next.topicId);
      if (next.unanswered) params.set('unanswered', 'true');
      setSearchParams(params, { replace: options?.replace });
    },
    [setSearchParams],
  );

  return (
    <Page>
      <div role="status" aria-live="polite" className="sr-only">
        {statusMessage}
      </div>
      <CommunityNav />
      <PageHeader
        title="Question board"
        description="Questions that found no answer in their room."
        action={
          <Link
            to="/board/mine"
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-control bg-surface-2 px-4 py-2 text-base font-bold text-fg hover:bg-surface-2-hover active:bg-surface-2-active"
          >
            My questions
          </Link>
        }
      />
      <BoardList
        topicId={topicId}
        unanswered={unanswered}
        onFiltersChange={handleFiltersChange}
      />
    </Page>
  );
}
