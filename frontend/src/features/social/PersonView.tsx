import { Link } from 'react-router';
import { Card } from '../../components/ui/card';
import { errorText } from '../../lib/errors';
import { LoadFailed } from '../progress';
import { PersonHeader } from './PersonHeader';
import { usePerson } from './state/usePerson';

/** Loading, unknown, failed or the person. */
export function PersonView({ userId }: { userId: string }) {
  const { query, isUnknown } = usePerson(userId);

  if (isUnknown) {
    return (
      <Card className="max-w-3xl space-y-4">
        <p className="text-sm text-fg">We could not find this person.</p>
        <Link
          to="/people"
          className="inline-flex min-h-11 items-center rounded-xl border border-control bg-surface-2 px-4 text-base font-bold text-fg hover:bg-surface-2-hover active:bg-surface-2-active"
        >
          Back to People
        </Link>
      </Card>
    );
  }
  if (query.data) return <PersonHeader key={userId} profile={query.data.profile} />;
  if (query.isError) {
    return (
      <div className="max-w-3xl">
        <LoadFailed
          message={errorText(query.error)}
          onRetry={() => void query.refetch()}
          isRetrying={query.isFetching}
        />
      </div>
    );
  }
  return (
    <Card className="max-w-3xl">
      <span role="status" className="sr-only">Loading this person.</span>
      <div aria-hidden="true" className="flex items-start gap-4">
        <div className="size-16 shrink-0 rounded-full bg-surface-3" />
        <div className="flex-1 space-y-2">
          <div className="h-8 w-48 max-w-full rounded-full bg-surface-3" />
          <div className="h-4 w-32 rounded-full bg-surface-3" />
        </div>
      </div>
    </Card>
  );
}
