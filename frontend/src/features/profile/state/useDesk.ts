import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Desk } from '@nexus/contracts';
import { errorText } from '../../../lib/errors';
import { userDeskQueryOptions } from '../../../services/queries';
import { updateUserDesk, type UpdateDeskPayload } from '../../../services/userService';

export function useDesk() {
  const query = useQuery(userDeskQueryOptions);
  const client = useQueryClient();
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  async function save(payload: UpdateDeskPayload, announce?: (desk: Desk) => string) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    setStatus('');
    const filter = { queryKey: userDeskQueryOptions.queryKey, exact: true };
    try {
      const result = await updateUserDesk(payload);
      await client.cancelQueries(filter);
      client.setQueryData(userDeskQueryOptions.queryKey, result);
      if (announce) setStatus(announce(result.desk));
    } catch (failure) {
      await client.cancelQueries(filter);
      setError(errorText(failure, { INVALID_INPUT: 'This could not be saved. Your desk was loaded again.' }));
    } finally {
      void client.invalidateQueries(filter);
      void client.invalidateQueries({ queryKey: ['social'] });
      locked.current = false;
      setBusy(false);
    }
  }

  return { query, busy, error, status, save };
}
