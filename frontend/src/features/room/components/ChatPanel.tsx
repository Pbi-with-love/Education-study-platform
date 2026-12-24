import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, MessageSquare, Send } from 'lucide-react';
import type { AuthUser, Question, ReactionType } from '@nexus/contracts';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { CHAT_CONTEXTS, CHAT_REACTION_OPTIONS } from '../constants';
import { formatTime } from '../format';
import type { OutboxMessage, RoomMessage } from '../state/roomReducer';
import type { MobileTab } from '../types';

function formatQuestionSnippet(body: string): string {
  return body.length > 80 ? `${body.slice(0, 77)}...` : body;
}

interface ChatPanelProps {
  isActive?: boolean;
  isVisible?: boolean;
  activeTab: MobileTab;
  chatLocked: boolean;
  messages: RoomMessage[];
  outbox: OutboxMessage[];
  currentUser: AuthUser;
  isLive: boolean;
  chatContext: string;
  chatInput: string;
  questions?: Question[];
  onChatContextChange: (emoji: string) => void;
  onChatInputChange: (value: string) => void;
  onSendMessage: (event: FormEvent) => void;
  onReaction: (messageId: string, reaction: ReactionType) => void;
  onRetryMessage: (localId: string) => void;
  onDeleteMessage: (localId: string) => void;
  onOpenQuestion?: (questionId: string) => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  isActive = true,
  isVisible = true,
  activeTab,
  chatLocked,
  messages,
  outbox,
  currentUser,
  isLive,
  chatContext,
  chatInput,
  questions = [],
  onChatContextChange,
  onChatInputChange,
  onSendMessage,
  onReaction,
  onRetryMessage,
  onDeleteMessage,
  onOpenQuestion,
}) => {
  const currentUserId = currentUser.id;
  const questionById = useMemo(
    () => new Map(questions.map((q) => [q.id, q])),
    [questions],
  );
  const listRef = useRef<HTMLDivElement | null>(null);
  const isAtBottomRef = useRef(true);
  const savedScrollTopRef = useRef<number | null>(null);
  const prevLastMessageIdRef = useRef<string | null>(null);
  const prevOutboxLenRef = useRef(outbox.length);
  const [hasUnread, setHasUnread] = useState(false);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || list.clientHeight === 0) return;
    const lastMessage = messages[messages.length - 1];
    const lastId = lastMessage?.id ?? null;
    const prevLastId = prevLastMessageIdRef.current;
    const isNewMessage = lastId !== null && lastId !== prevLastId;
    prevLastMessageIdRef.current = lastId;

    const outboxGrew = outbox.length > prevOutboxLenRef.current;
    prevOutboxLenRef.current = outbox.length;

    if (outboxGrew) {
      list.scrollTop = list.scrollHeight;
      isAtBottomRef.current = true;
      savedScrollTopRef.current = list.scrollTop;
      setHasUnread(false);
      return;
    }

    if (prevLastId === null) {
      if (isAtBottomRef.current) {
        list.scrollTop = list.scrollHeight;
      } else if (savedScrollTopRef.current !== null) {
        list.scrollTop = savedScrollTopRef.current;
      }
      return;
    }

    if (isNewMessage) {
      if (isAtBottomRef.current || lastMessage?.senderUserId === currentUserId) {
        list.scrollTop = list.scrollHeight;
        isAtBottomRef.current = true;
        savedScrollTopRef.current = list.scrollTop;
        setHasUnread(false);
      } else {
        setHasUnread(true);
      }
      return;
    }

    if (isAtBottomRef.current) {
      list.scrollTop = list.scrollHeight;
    } else if (savedScrollTopRef.current !== null) {
      list.scrollTop = savedScrollTopRef.current;
    }
  }, [activeTab, chatLocked, currentUserId, isActive, isVisible, messages, outbox.length]);

  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === 'undefined') return;
    let prevHeight = list.clientHeight;
    const handleScroll = () => {
      if (list.clientHeight === 0 || list.clientHeight !== prevHeight) return;
      savedScrollTopRef.current = list.scrollTop;
      const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight <= 24;
      isAtBottomRef.current = atBottom;
      if (atBottom) {
        setHasUnread(false);
      }
    };
    list.addEventListener('scroll', handleScroll, { passive: true });
    const observer = new ResizeObserver(() => {
      const nextHeight = list.clientHeight;
      if (nextHeight > 0 && isAtBottomRef.current) {
        list.scrollTop = list.scrollHeight;
      } else if (nextHeight > 0 && prevHeight === 0 && savedScrollTopRef.current !== null) {
        list.scrollTop = savedScrollTopRef.current;
      }
      prevHeight = nextHeight;
    });
    observer.observe(list);
    return () => {
      list.removeEventListener('scroll', handleScroll);
      observer.disconnect();
    };
  }, []);

  const handleJumpToBottom = () => {
    const list = listRef.current;
    if (list) {
      list.scrollTop = list.scrollHeight;
      savedScrollTopRef.current = list.scrollTop;
    }
    isAtBottomRef.current = true;
    setHasUnread(false);
  };

  return (
    <aside className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-1">
      <div className="sr-only lg:not-sr-only lg:shrink-0 lg:p-4 lg:border-b lg:border-line">
        <p className="text-base font-bold text-fg flex items-center gap-2">
          <MessageSquare size={18} className="text-accent shrink-0" aria-hidden="true" />
          Live Chat
        </p>
        <p className="text-xs text-fg-muted mt-1">
          {chatLocked ? '🔒 Locked during PROBLEM phase' : 'Messages are live and persisted.'}
        </p>
      </div>

      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        {messages.map((message) => {
          const isOwn = message.senderUserId === currentUserId;
          const linkedQuestion = message.questionId
            ? questionById.get(message.questionId)
            : undefined;

          return (
            <div key={message.id}>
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
                    {message.body}
                  </div>
                </div>
              </div>

              <div className={`flex items-center gap-1 mt-1 flex-wrap ${isOwn ? 'justify-end' : 'pl-8'}`}>
                {CHAT_REACTION_OPTIONS.map((emoji) => {
                  const msgReactions = message.reactions || [];
                  const myReact = msgReactions.find((r) => r.reaction === emoji && r.userId === currentUserId);
                  const count = msgReactions.filter((r) => r.reaction === emoji).length;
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
              </div>
            </div>
          );
        })}

        {outbox.length > 0 && (
          <div className="space-y-4">
            {outbox.map((item) => {
            const isFailed = item.state === 'failed';
            const senderName = currentUser.displayName || currentUser.username || '';
            const linkedQuestion = item.questionId
              ? questionById.get(item.questionId)
              : undefined;

            return (
              <div key={item.localId}>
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
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={!isLive}
                          onClick={() => onRetryMessage(item.localId)}
                        >
                          Retry
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => onDeleteMessage(item.localId)}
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

      {hasUnread && (
        <div className="shrink-0 px-4 pt-2 flex justify-center border-t border-line">
          <Button type="button" variant="soft" onClick={handleJumpToBottom} className="w-full">
            New messages
          </Button>
        </div>
      )}

      {messages.length > 0 && !chatLocked && (
        <div className="shrink-0 px-4 pt-2 border-t border-line">
          <button
            type="button"
            onClick={() => {
              const last = messages[messages.length - 1];
              if (last) onReaction(last.id, '❓');
            }}
            className="w-full min-h-11 px-3 py-2 rounded-xl bg-surface-2 text-fg-muted text-xs hover:bg-surface-2-hover hover:text-fg active:bg-surface-1 text-center"
          >
            ❓ I don&apos;t understand the last message
          </button>
        </div>
      )}

      <form
        onSubmit={onSendMessage}
        data-chat-composer-visible={isActive && activeTab === 'chat' && !chatLocked ? 'true' : undefined}
        className="shrink-0 p-4 border-t border-line space-y-2 bg-surface-1"
      >
        {chatLocked ? (
          <div className="rounded-xl bg-surface-2 border border-line px-4 py-3 text-sm text-fg-muted text-center">
            🔒 Chat unlocked in DISCUSSION phase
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
              <Label htmlFor="room-chat-input" className="sr-only">
                Chat message
              </Label>
              <Input
                id="room-chat-input"
                value={chatInput}
                onChange={(e) => onChatInputChange(e.target.value)}
                placeholder={chatContext === '💬' ? 'Send a message...' : `${chatContext} Type here...`}
                className="flex-1 min-w-0"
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
    </aside>
  );
};
