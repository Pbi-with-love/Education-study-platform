import { useQuery } from '@tanstack/react-query';
import type { HttpError } from '../../../lib/http';
import { socialPersonQueryOptions } from '../../../services/socialService';

export function usePerson(userId: string) {
  const query = useQuery(socialPersonQueryOptions(userId));
  const code = (query.error as HttpError | null)?.code;
  return {
    query,
    // A malformed id is answered INVALID_INPUT; for the reader it is the same: no such person.
    isUnknown: code === 'USER_NOT_FOUND' || code === 'INVALID_INPUT',
  };
}
