import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { errorText } from '../../../lib/errors';
import { invalidateNoteLists, pinNote } from '../../../services/noteService';
import type { PinSubmitResult } from '../PinDialog';

export function usePinNote() {
  const queryClient = useQueryClient();

  return useCallback(
    async (messageId: string, share: 'private' | 'group'): Promise<PinSubmitResult> => {
      try {
        const result = await pinNote({ messageId, share });
        invalidateNoteLists(queryClient);
        return { ok: true, alreadyPinned: result.alreadyPinned };
      } catch (error) {
        return {
          ok: false,
          message: errorText(error, {
            MESSAGE_NOT_FOUND: 'This message has been deleted.',
          }),
        };
      }
    },
    [queryClient],
  );
}
