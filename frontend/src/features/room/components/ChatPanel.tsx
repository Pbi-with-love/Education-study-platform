import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, MessageSquare, Send } from 'lucide-react';
import type { AuthUser, Question, ReactionType } from '@nexus/contracts';
import { Button } from '../../../components/ui/button';
import { CHAT_CONTEXTS, CHAT_REACTION_OPTIONS, LOCKED_CHAT_TEXT } from '../constants';
import { formatTime } from '../format';
import { ContentMenu } from './moderation/ContentMenu';
import { ChatInput, MessageText, useChatScroll, type MentionCandidate } from '../../chat';
import { ROOM_MESSAGES } from '../state/messages';
import type { ContentAction, Role } from '../state/moderation';
import type { OlderState, OutboxMessage, RoomMessage } from '../state/roomReducer';
import type { MobileTab } from '../types';

function formatQuestionSnippet(body: string): string {
  return body.length > 80 ? `${body.slice(0, 77)}...` : body;
}

interface ChatPanelProps {
  isActive?: boolean;
  isVisible?: boolean;
  activeTab: MobileTab;
  chatLocked: boolean;
  /** A viewer reads: no composer, no reactions. */
  isLurking?: boolean;
  messages: RoomMessage[];
  outbox: OutboxMessage[];
  currentUser: AuthUser;
  isLive: boolean;
  chatContext: string;
  chatInput: string;
  questions?: Question[];
  hasOlder?: boolean;
  reachedStart?: boolean;
  older?: OlderState;
  missedSince?: string | null;
  lastOlderAddedCount?: number | null;
  onLoadOlderMessages?: () => void;
  onChatContextChange: (emoji: string) => void;
  onChatInputChange: (value: string) => void;
  onSendMessage: (event: FormEvent) => void;
  onReaction: (messageId: string, reaction: ReactionType) => void;
  onRetryMessage: (clientMessageId: string) => void;
  onDeleteMessage: (clientMessageId: string) => void;
  onOpenQuestion?: (questionId: string) => void;
  myRole?: Role;
  mentionCandidates?: readonly MentionCandidate[];
  scrollContainerRef?: React.MutableRefObject<HTMLDivElement | null>;
  onMessageAction?: (
    action: ContentAction,
    message: RoomMessage,
    triggerEl: HTMLButtonElement | null,
  ) => void;
  onPinMessage?: (message: RoomMessage, triggerEl: HTMLButtonElement | null) => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  isActive = true,
  isVisible = true,
  activeTab,
  chatLocked,
  isLurking = false,
  messages,
  outbox,
  currentUser,
  isLive,
  chatContext,
  chatInput,
  questions = [],
  hasOlder = false,
  reachedStart = false,
  older = { status: 'idle', before: null },
  missedSince = null,
  lastOlderAddedCount = null,
  onLoadOlderMessages,
  onChatContextChange,
  onChatInputChange,
  onSendMessage,
  onReaction,
  onRetryMessage,
  onDeleteMessage,
  onOpenQuestion,
  myRole = 'member',
  mentionCandidates = [],
  scrollContainerRef,
  onMessageAction,
  onPinMessage,
}) => {
  const currentUserId = currentUser.id;
  const questionById = useMemo(
    () => new Map(questions.map((q) => [q.id, q])),
    [questions],
  );
  const visibleOutbox = useMemo(() => outbox.filter((item) => !item.hidden), [outbox]);
  const { listRef, isAtBottom, jumpToBottom } = useChatScroll({
    messages,
    outbox: visibleOutbox,
    isActive,
    isVisible,
    activeTab,
    chatLocked,
    isLive,
    hasOlder,
    olderStatus: older.status,
    onLoadOlderMessages,
  });

  const loadBtnRef = useRef<HTMLButtonElement | null>(null);
  const startTextRef = useRef<HTMLParagraphElement | null>(null);
  const loadBtnHadFocusRef = useRef(false);
  const [historyAnnouncement, setHistoryAnnouncement] = useState('');
  const prevOlderStatusRef = useRef<OlderState['status']>(older.status);
  const prevReachedStartRef = useRef(reachedStart);
  const prevMissedActiveRef = useRef(Boolean(missedSince && hasOlder));
  const isWalking = older.status === 'loading' && older.before === null;

  useEffect(() => {
    const onFocusIn = () => {
      loadBtnHadFocusRef.current =
        loadBtnRef.current !== null && document.activeElement === loadBtnRef.current;
    };
    // A click on plain text drops focus to <body> without a focusin.
    const onPointerDown = (event: Event) => {
      if (!loadBtnRef.current?.contains(event.target as Node)) loadBtnHadFocusRef.current = false;
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  useLayoutEffect(() => {
    if (!hasOlder && reachedStart && loadBtnHadFocusRef.current) {
      loadBtnHadFocusRef.current = false;
      startTextRef.current?.focus();
    }
  }, [hasOlder, reachedStart]);

  useEffect(() => {
    const prevStatus = prevOlderStatusRef.current;
    const prevReached = prevReachedStartRef.current;
    const missedActive = Boolean(missedSince && hasOlder) && !isWalking;
    const prevMissed = prevMissedActiveRef.current;

    prevOlderStatusRef.current = older.status;
    prevReachedStartRef.current = reachedStart;
    prevMissedActiveRef.current = missedActive;

    if (older.status === 'loading' && prevStatus !== 'loading') {
      setHistoryAnnouncement('');
      return;
    }

    const parts: string[] = [];
    if (older.status === 'failed' && prevStatus !== 'failed') {
      parts.push(ROOM_MESSAGES.OLDER_LOAD_FAILED);
    } else if (prevStatus === 'loading' && older.status === 'idle') {
      if (lastOlderAddedCount && lastOlderAddedCount > 0) {
        parts.push(`${lastOlderAddedCount} older messages loaded.`);
      }
      if (reachedStart && !prevReached) {
        parts.push(ROOM_MESSAGES.CHAT_START);
      }
    } else if (reachedStart && !prevReached) {
      parts.push(ROOM_MESSAGES.CHAT_START);
    }

    if (missedActive && !prevMissed) {
      parts.push(ROOM_MESSAGES.MISSED_MESSAGES);
    }

    if (parts.length > 0) {
      setHistoryAnnouncement(parts.join(' '));
    }
  }, [hasOlder, isWalking, lastOlderAddedCount, missedSince, older.status, reachedStart]);

  const isLoadingOlder = older.status === 'loading';
  const showMissedBanner = Boolean(missedSince && hasOlder) && !isWalking;

  return (
    <aside className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-1">
      <div className="sr-only lg:not-sr-only lg:shrink-0 lg:p-4 lg:border-b lg:border-line">
        <p className="text-base font-bold text-fg flex items-center gap-2">
          <MessageSquare size={18} className="text-accent shrink-0" aria-hidden="true" />
          Live Chat
        </p>
        <p className="text-xs text-fg-muted mt-1">
          {chatLocked ? LOCKED_CHAT_TEXT : 'Messages are live and persisted.'}
        </p>
      </div>

      <div
        ref={(el) => {
          listRef.current = el;
          if (scrollContainerRef) {
            scrollContainerRef.current = el;
          }
        }}
        tabIndex={-1}
        style={{ overflowAnchor: 'none' }}
        className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 focus:outline-none"
      >
        {showMissedBanner && (
          <p className="bg-warning-tint text-warning rounded-xl px-3 py-2 text-xs text-center">
            {ROOM_MESSAGES.MISSED_MESSAGES}
          </p>
        )}

        {hasOlder && (
          <div className="space-y-2">
            {older.status === 'failed' && (
              <p className="bg-danger-tint text-danger rounded-xl px-3 py-2 text-xs text-center">
                {ROOM_MESSAGES.OLDER_LOAD_FAILED}
              </p>
            )}
            {/* One button for all states, so that focus survives a failure. */}
            <Button
              ref={loadBtnRef}
              type="button"
              variant="secondary"
              className="w-full"
              aria-busy={isLoadingOlder}
              aria-disabled={isLoadingOlder}
              onClick={() => {
                if (!isLoadingOlder) {
                  onLoadOlderMessages?.();
                }
              }}
            >
              {isLoadingOlder ? 'Loading...' : older.status === 'failed' ? 'Try again' : 'Load older messages'}
            </Button>
          </div>
        )}

        {!hasOlder && reachedStart && (
          <p
            ref={startTextRef}
            tabIndex={-1}
            className="text-xs text-fg-muted text-center py-2 focus:outline-none"
          >
            {ROOM_MESSAGES.CHAT_START}
          </p>
        )}

        {messages.map((message) => {
          const isOwn = message.senderUserId === currentUserId;
          const linkedQuestion = message.questionId
            ? questionById.get(message.questionId)
            : undefined;

          return (
            <div key={message.id} data-message-id={message.id}>
              <div className={`flex gap-2 min-w-0 ${isOwn ? 'flex-row-reverse' : ''}`}>
                <div className="size-8 shrink-0 rounded-full overflow-hidden bg-surface-3 border border-line">
                  <img
                    src={message.senderAvatarUrl || undefined}
                    alt={message.senderName || ''}
                    className="size-full object-cover"
                  />
                </div>
                <div className={`min-w-0 max-w-[85%] flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                  <div className="flex items-center gap-2 text-xs text-fg-subtle mb-1 max-w-full">
                    <span className="truncate" title={message.senderName || undefined}>
                      {message.senderName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0 whitespace-nowrap tabular-nums">
                      {formatTime(message.createdAt)}
                    </span>
                  </div>
                  <div
                    className={`rounded-2xl px-4 py-3 text-sm text-left whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-full ${
                      isOwn ? 'bg-primary-tint text-fg rounded-tr-lg' : 'bg-surface-2 text-fg rounded-tl-lg'
                    }`}
                  >
                    {linkedQuestion && (
                      <button
                        type="button"
                        onClick={() => onOpenQuestion?.(linkedQuestion.id)}
                        className="block w-full text-left text-xs text-primary underline mb-1 min-h-11 py-1 break-words"
                      >
                        Answer to: {formatQuestionSnippet(linkedQuestion.body)}
                      </button>
                    )}
                    <MessageText
                      body={message.body}
                      mentions={message.mentions}
                      currentUserId={currentUserId}
                    />
                  </div>
                </div>
              </div>

              <div className={`flex items-center gap-1 mt-1 flex-wrap ${isOwn ? 'justify-end' : 'pl-8'}`}>
                {CHAT_REACTION_OPTIONS.map((emoji) => {
                  const msgReactions = message.reactions || [];
                  const myReact = msgReactions.find((r) => r.reaction === emoji && r.userId === currentUserId);
                  const count = msgReactions.filter((r) => r.reaction === emoji).length;
                  if (isLurking) {
                    return count > 0 ? (
                      <span key={emoji} className="h-7 px-2 inline-flex items-center gap-1 text-xs text-fg-muted">
                        {emoji} {count}
                      </span>
                    ) : null;
                  }
                  return (
                    <button
                      key={emoji}
                      type="button"
                      aria-pressed={Boolean(myReact)}
                      aria-label={`React with ${emoji}${count > 0 ? ` (${count})` : ''}`}
                      onClick={() => onReaction(message.id, emoji)}
                      className="group min-w-11 min-h-11 lg:min-w-8 lg:min-h-8 inline-flex items-center justify-center rounded-full p-1"
                    >
                      <span
                        className={`h-7 px-2 rounded-full inline-flex items-center justify-center gap-1 text-xs border transition-colors duration-[var(--duration-interact)] ease-[var(--ease-interact)] ${
                          myReact
                            ? 'bg-primary-tint border-control text-fg group-hover:bg-primary-tint-hover group-active:bg-primary-tint-active'
                            : 'bg-surface-2 border-transparent text-fg-muted group-hover:bg-surface-2-hover group-hover:text-fg group-active:bg-surface-1'
                        }`}
                      >
                        {emoji}
                        {count > 0 ? ` ${count}` : ''}
                      </span>
                    </button>
                  );
                })}
                {(onMessageAction || onPinMessage) && (
                  <ContentMenu
                    label={`Actions for message from ${message.senderName || 'Deleted user'}`}
                    isAuthor={isOwn}
                    role={myRole}
                    isWatching={isLurking}
                    compactOnDesktop
                    className={isOwn ? '' : 'ml-auto'}
                    onAction={(action, triggerEl) => onMessageAction?.(action, message, triggerEl)}
                    onPin={
                      onPinMessage ? (triggerEl) => onPinMessage(message, triggerEl) : undefined
                    }
                  />
                )}
              </div>
            </div>
          );
        })}

        {visibleOutbox.length > 0 && (
          <div className="space-y-4">
            {visibleOutbox.map((item) => {
            const isFailed = item.state === 'failed';
            const canRetry = isFailed && item.code !== 'MESSAGE_NOT_FOUND';
            const senderName = currentUser.displayName || currentUser.username || '';
            const linkedQuestion = item.questionId
              ? questionById.get(item.questionId)
              : undefined;

            return (
              <div key={item.clientMessageId}>
                <div className="flex gap-2 min-w-0 flex-row-reverse">
                  <div className="size-8 shrink-0 rounded-full overflow-hidden bg-surface-3 border border-line">
                    <img
                      src={currentUser.avatarUrl || undefined}
                      alt={senderName}
                      className="size-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 max-w-[85%] flex flex-col items-end">
                    <div
                      className={`rounded-2xl rounded-tr-lg px-4 py-3 text-sm text-left whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-full ${
                        isFailed
                          ? 'bg-danger-tint border border-danger text-fg'
                          : 'bg-primary-tint text-fg opacity-80'
                      }`}
                    >
                      {linkedQuestion && (
                        <button
                          type="button"
                          onClick={() => onOpenQuestion?.(linkedQuestion.id)}
                          className="block w-full text-left text-xs text-primary underline mb-1 min-h-11 py-1 break-words"
                        >
                          Answer to: {formatQuestionSnippet(linkedQuestion.body)}
                        </button>
                      )}
                      {item.body}
                    </div>
                    <div aria-live="polite">
                      {isFailed ? (
                        <p className="text-xs text-danger mt-1 flex items-center gap-1 justify-end flex-wrap text-right">
                          <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
                          <span>Not sent</span>
                          {item.reason ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{item.reason}</span>
                            </>
                          ) : null}
                        </p>
                      ) : null}
                    </div>
                    {isFailed ? (
                      <div className="flex items-center justify-end gap-2 mt-2 flex-wrap">
                        {canRetry && (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={!isLive}
                            onClick={() => onRetryMessage(item.clientMessageId)}
                          >
                            Retry
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => onDeleteMessage(item.clientMessageId)}
                        >
                          Delete
                        </Button>
                      </div>
                    ) : (
                      <p className="text-xs text-fg-muted mt-1 flex items-center gap-1 justify-end">
                        Sending...
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          </div>
        )}
      </div>

      <div aria-live="polite" className="sr-only">
        {historyAnnouncement}
      </div>

      {(!isAtBottom || (messages.length > 0 && !chatLocked && !isLurking)) && (
        <div className="shrink-0 px-4 py-2 bg-surface-1 grid grid-cols-2 gap-2">
          {!isAtBottom && (
            <Button type="button" variant="soft" onClick={jumpToBottom} className="w-full">
              Go to newest
            </Button>
          )}
          {messages.length > 0 && !chatLocked && !isLurking && (
            <button
              type="button"
              onClick={() => {
                const last = messages[messages.length - 1];
                if (last) onReaction(last.id, '❓');
              }}
              className={`${!isAtBottom ? '' : 'col-span-2'} w-full min-h-11 px-3 py-2 rounded-xl bg-surface-2 text-fg-muted text-xs hover:bg-surface-2-hover hover:text-fg active:bg-surface-1 text-center`}
            >
              ❓ I don&apos;t understand
            </button>
          )}
        </div>
      )}

      {!isLurking && (
      <form
        onSubmit={onSendMessage}
        data-chat-composer-visible={isActive && activeTab === 'chat' && !chatLocked ? 'true' : undefined}
        className="shrink-0 p-4 border-t border-line space-y-2 bg-surface-1"
      >
        {chatLocked ? (
          <div className="rounded-xl bg-surface-2 border border-line px-4 py-3 text-sm text-fg-muted text-center">
            {LOCKED_CHAT_TEXT}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-4 gap-1">
              {CHAT_CONTEXTS.map((ctx) => (
                <button
                  key={ctx.emoji}
                  type="button"
                  aria-pressed={chatContext === ctx.emoji}
                  onClick={() => onChatContextChange(ctx.emoji)}
                  title={ctx.label}
                  className={`min-h-11 px-1 rounded-xl text-xs font-bold flex items-center justify-center gap-1 border ${
                    chatContext === ctx.emoji
                      ? 'bg-surface-3 border-control text-fg hover:bg-surface-3-hover active:bg-surface-3-active'
                      : 'bg-surface-2 border-transparent text-fg-muted hover:bg-surface-2-hover hover:text-fg active:bg-surface-1'
                  }`}
                >
                  <span>{ctx.emoji}</span>
                  <span className="hidden lg:inline">{ctx.label}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <ChatInput
                id="room-chat-input"
                label="Chat message"
                value={chatInput}
                onChange={onChatInputChange}
                mentionCandidates={mentionCandidates}
                placeholder={chatContext === '💬' ? 'Send a message...' : `${chatContext} Type here...`}
              />
              <Button
                type="submit"
                variant="secondary"
                size="icon"
                aria-label="Send message"
                title="Send message"
              >
                <Send size={18} />
              </Button>
            </div>
          </>
        )}
      </form>
      )}
    </aside>
  );
};
