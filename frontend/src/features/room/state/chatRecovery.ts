import type { AckResult, ChatMessage, ErrorCode, RoomMessagesResponse, RoomSnapshot } from '@nexus/contracts';
import { mergeOlder, reaches } from '../../chat';
import type { OutboxMessage, RoomAction, RoomMessage } from './roomReducer';

export type SendResult =
  | AckResult
  | {
      ok: false;
      code: ErrorCode;
      message: string;
      local: 'offline' | 'dropped' | 'timeout';
    };

interface RepeatOutboxOptions {
  entries: OutboxMessage[];
  roomId: string;
  sessionId: string;
  getOutbox?: () => OutboxMessage[];
  isCurrent: () => boolean;
  sendChat: (payload: {
    roomId: string;
    sessionId: string;
    body: string;
    questionId?: string;
    clientMessageId: string;
    mentionIds?: string[];
  }) => Promise<SendResult>;
  extractChatMessage: (data: unknown) => ChatMessage | undefined;
  mapChatSendFailure: (res: Extract<SendResult, { ok: false }>) => {
    reason: string;
    code?: ErrorCode;
  };
  onDispatch: (action: RoomAction) => void;
}

export async function repeatSendingOutbox({
  entries,
  roomId,
  sessionId,
  getOutbox,
  isCurrent,
  sendChat,
  extractChatMessage,
  mapChatSendFailure,
  onDispatch,
}: RepeatOutboxOptions): Promise<void> {
  for (const entry of entries) {
    if (!isCurrent()) return;
    const latest = getOutbox?.().find((item) => item.clientMessageId === entry.clientMessageId);
    if (getOutbox && (!latest || latest.state !== 'sending')) continue;
    const payload = {
      roomId,
      sessionId,
      body: entry.body,
      ...(entry.questionId ? { questionId: entry.questionId } : {}),
      ...(entry.mentionIds && entry.mentionIds.length > 0 ? { mentionIds: entry.mentionIds } : {}),
      clientMessageId: entry.clientMessageId,
    };
    const res = await sendChat(payload);
    if (!isCurrent()) return;
    if (!res.ok) {
      if ('local' in res && res.local === 'dropped') return;
      const failure = mapChatSendFailure(res);
      onDispatch({
        type: 'OUTBOX_ACK_FAIL',
        clientMessageId: entry.clientMessageId,
        reason: failure.reason,
        code: failure.code,
      });
      continue;
    }
    onDispatch({
      type: 'OUTBOX_ACK_OK',
      clientMessageId: entry.clientMessageId,
      message: extractChatMessage(res.data),
    });
  }
}

interface WalkPagesOptions {
  roomId: string;
  snapshotFirstId: string;
  oldestHeld: RoomMessage;
  isCurrent: () => boolean;
  getMessagesPage: (
    roomId: string,
    before: string,
    signal: AbortSignal,
  ) => Promise<RoomMessagesResponse>;
  onDispatch: (action: RoomAction) => void;
  onController: (controller: AbortController | null) => void;
  timeoutMs: number;
  maxPages: number;
}

export async function walkPagesOnReturn({
  roomId,
  snapshotFirstId,
  oldestHeld,
  isCurrent,
  getMessagesPage,
  onDispatch,
  onController,
  timeoutMs,
  maxPages,
}: WalkPagesOptions): Promise<void> {
  let before = snapshotFirstId;
  let walked: RoomSnapshot['messages'] = [];
  let hasMore = true;
  let failed = false;
  onDispatch({ type: 'RETURN_WALK_START' });

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    if (!isCurrent()) return;
    const controller = new AbortController();
    onController(controller);
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await getMessagesPage(roomId, before, controller.signal);
      clearTimeout(timer);
      onController(null);
      if (!isCurrent()) return;

      walked = mergeOlder(walked, res.messages);
      if (!res.hasMore || res.messages.length === 0) {
        hasMore = false;
        break;
      }
      if (reaches(res.messages, oldestHeld)) {
        hasMore = res.hasMore;
        break;
      }
      const nextBefore = res.messages[0].id;
      if (nextBefore === before) {
        hasMore = false;
        break;
      }
      before = nextBefore;
      hasMore = res.hasMore;
    } catch {
      clearTimeout(timer);
      onController(null);
      if (!isCurrent()) return;
      failed = true;
      hasMore = true;
      break;
    }
  }

  if (!isCurrent()) return;
  onDispatch({
    type: 'RETURN_WALK_DONE',
    snapshotFirstId,
    pages: walked,
    hasMore,
    failed,
  });
}
