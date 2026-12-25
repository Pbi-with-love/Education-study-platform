import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { toast } from 'sonner';
import { errorText, type ErrorTexts } from '../../lib/errors';

export interface CommandOptions {
  /** The polite status after success. */
  success: string;
  /** Refusals shown in the dialog, which stays. */
  texts?: ErrorTexts;
  /** Refusals after which the dialog closes and the lists load again. */
  closeOn?: ErrorTexts;
  /** The command also changes what the lobby and the previews show. */
  alsoRooms?: boolean;
  /** Takes the place of the reload and the status. */
  onDone?: () => void;
}

/** What happens after every command. `null` closes the dialog; a string is the refusal. */
export function useAdminCommand() {
  const queryClient = useQueryClient();

  return useCallback(
    async (request: () => Promise<unknown>, options: CommandOptions): Promise<string | null> => {
      // Waiting here means the row has changed before the dialog closes and focus goes back.
      const reload = () =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: ['admin'] }),
          options.alsoRooms ? queryClient.invalidateQueries({ queryKey: ['rooms'] }) : null,
        ]);
      try {
        await request();
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        const closeText =
          typeof code === 'string' && options.closeOn && Object.hasOwn(options.closeOn, code)
            ? options.closeOn[code]
            : undefined;
        if (!closeText) return errorText(error, options.texts);
        await reload();
        toast(closeText);
        return null;
      }
      if (options.onDone) {
        options.onDone();
        return null;
      }
      await reload();
      toast(options.success);
      return null;
    },
    [queryClient],
  );
}
