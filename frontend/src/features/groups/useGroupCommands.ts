import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { HttpError } from '../../lib/http';
import { reloadGroups } from '../../services/groupService';
import { groupErrorText } from './texts';

export type CommandOutcome<T> =
  | { ok: true; value: T }
  // `message` is empty when the command was ignored because one is running already.
  | { ok: false; message: string; code?: string };

export type RunCommand = <T>(
  key: string,
  call: () => Promise<T>,
  describe?: (error: unknown) => string,
) => Promise<CommandOutcome<T>>;

/** One command at a time; after each, whatever it answered, the groups are loaded again. */
export function useGroupCommands() {
  const client = useQueryClient();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run: RunCommand = useCallback(
    async (key, call, describe = groupErrorText) => {
      if (inFlight.current) return { ok: false, message: '' };
      inFlight.current = true;
      setBusyKey(key);
      try {
        const value = await call();
        await reloadGroups(client);
        return { ok: true, value };
      } catch (error) {
        await reloadGroups(client);
        return { ok: false, message: describe(error), code: (error as HttpError).code };
      } finally {
        inFlight.current = false;
        if (mounted.current) setBusyKey(null);
      }
    },
    [client],
  );

  return { busyKey, run, mounted };
}
