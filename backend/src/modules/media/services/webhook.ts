import { WebhookReceiver } from 'livekit-server-sdk';
import { AppError } from '../../../platform/appError.ts';

const relevant = new Set(['participant_joined', 'participant_left', 'track_published']);

export type ReadNotice = (body: string, signature?: string) => Promise<string | undefined>;

// Returns the room to check. The rest of a notice is never trusted, so repeats and reordering are harmless.
export function createNoticeReader({ apiKey, apiSecret }: { apiKey: string; apiSecret: string }): ReadNotice {
  const receiver = new WebhookReceiver(apiKey, apiSecret);
  return async (body, signature) => {
    const notice = await receiver.receive(body, signature).catch(() => {
      throw new AppError('UNAUTHENTICATED', 'Invalid webhook signature.');
    });
    return relevant.has(notice.event) ? notice.room?.name : undefined;
  };
}
