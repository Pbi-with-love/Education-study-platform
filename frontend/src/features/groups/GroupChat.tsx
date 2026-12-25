import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Send, User } from 'lucide-react';
import type { GroupLastSessionResponse, GroupMessage, GroupRole } from '@nexus/contracts';
import { Button } from '../../components/ui/button';
import {
  ChatInput,
  ContentMenu,
  idsIn,
  MessageText,
  useChatScroll,
  type ContentAction,
  type MentionCandidate,
} from '../chat';
import type { GroupOutboxItem } from './state/GroupChatProvider';
import type { GroupMember } from './MemberList';
import { PinnedSession } from './PinnedSession';
import { PersonAvatar } from './PersonAvatar';
import { formatDay } from './rules';
import type { PartStatus } from './parts';

type Session = NonNullable<GroupLastSessionResponse['lastSession']>;

interface GroupChatProps {
  myUserId: string;
  role: GroupRole;
  members: readonly GroupMember[];
  messages: readonly GroupMessage[];
  outbox: readonly GroupOutboxItem[];
  isLoading: boolean;
  isError: boolean;
  errorText: string;
  hasOlder: boolean;
  olderStatus: 'idle' | 'loading' | 'failed';
  reachedStart: boolean;
  lastOlderAddedCount: number | null;
  lastSession: Session | null | undefined;
  lastSessionStatus: PartStatus;
  isVisible?: boolean;
  activeTab?: string;
  onRetry: () => void;
  onRetryLastSession: () => void;
  onLoadOlder: () => void;
  onSend: (body: string, mentionIds?: string[]) => boolean;
  onRetryOutbox: (clientMessageId: string) => void;
  onDeleteOutbox: (clientMessageId: string) => void;
  onMessageAction: (
    action: ContentAction,
    message: GroupMessage,
    trigger: HTMLButtonElement | null,
  ) => void;
  onPinMessage?: (message: GroupMessage, trigger: HTMLButtonElement | null) => void;
  scrollContainerRef?: React.MutableRefObject<HTMLDivElement | null>;
  draft?: string;
  onDraftChange?: (value: string) => void;
  fillHeight?: boolean;
}

function localDateKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const GroupChat: React.FC<GroupChatProps> = ({
  myUserId,
  role,
  members,
  messages,
  outbox,
  isLoading,
  isError,
  errorText,
  hasOlder,
  olderStatus,
  reachedStart,
  lastOlderAddedCount,
  lastSession,
  lastSessionStatus,
  isVisible = true,
  activeTab = 'chat',
  onRetry,
  onRetryLastSession,
  onLoadOlder,
  onSend,
  onRetryOutbox,
  onDeleteOutbox,
  onMessageAction,
  onPinMessage,
  scrollContainerRef,
  draft: controlledDraft,
  onDraftChange,
  fillHeight = false,
}) => {
  const [localDraft, setLocalDraft] = useState('');
  const draft = controlledDraft ?? localDraft;
  const setDraft = onDraftChange ?? setLocalDraft;
  const [historyAnnouncement, setHistoryAnnouncement] = useState('');
  const [outboxAnnouncement, setOutboxAnnouncement] = useState('');

  const mentionCandidates = useMemo<MentionCandidate[]>(
    () =>
      members
        .filter((m) => m.userId !== myUserId)
        .map((m) => ({
          userId: m.userId,
          username: m.username,
          displayName: m.displayName,
          avatarUrl: m.avatarUrl,
        })),
    [members, myUserId],
  );

  const { listRef, isAtBottom, jumpToBottom } = useChatScroll({
    messages,
    outbox,
    isActive: true,
    isVisible,
    activeTab,
    chatLocked: false,
    isLive: true,
    hasOlder,
    olderStatus,
    onLoadOlderMessages: onLoadOlder,
  });

  const loadBtnRef = useRef<HTMLButtonElement | null>(null);
  const startTextRef = useRef<HTMLParagraphElement | null>(null);
  const loadBtnHadFocusRef = useRef(false);
  const prevOlderStatusRef = useRef<'idle' | 'loading' | 'failed'>(olderStatus);
  const prevReachedStartRef = useRef(reachedStart);
  const announcedFailuresRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    const onFocusIn = () => {
      loadBtnHadFocusRef.current =
        loadBtnRef.current !== null && document.activeElement === loadBtnRef.current;
    };
    const onPointerDown = (event: Event) => {
      if (!loadBtnRef.current?.contains(event.target as Node)) {
        loadBtnHadFocusRef.current = false;
      }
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
    prevOlderStatusRef.current = olderStatus;
    prevReachedStartRef.current = reachedStart;

    if (olderStatus === 'loading' && prevStatus !== 'loading') {
      setHistoryAnnouncement('');
      return;
    }

    const parts: string[] = [];
    if (olderStatus === 'failed' && prevStatus !== 'failed') {
      parts.push('We could not load older messages.');
    } else if (prevStatus === 'loading' && olderStatus === 'idle') {
      if (lastOlderAddedCount && lastOlderAddedCount > 0) {
        parts.push(`${lastOlderAddedCount} older messages loaded.`);
      }
      if (reachedStart && !prevReached) {
        parts.push('This is the start of the chat.');
      }
    } else if (reachedStart && !prevReached) {
      parts.push('This is the start of the chat.');
    }

    if (parts.length > 0) {
      setHistoryAnnouncement(parts.join(' '));
    }
  }, [lastOlderAddedCount, olderStatus, reachedStart]);

  useEffect(() => {
    const currentFailed = new Map<string, string>();
    const newlyFailed: string[] = [];
    for (const item of outbox) {
      if (item.state === 'failed') {
        const msg = item.reason ? `Not sent. ${item.reason}` : 'Not sent.';
        currentFailed.set(item.clientMessageId, msg);
        if (announcedFailuresRef.current.get(item.clientMessageId) !== msg) {
          newlyFailed.push(msg);
        }
      }
    }
    announcedFailuresRef.current = currentFailed;
    if (newlyFailed.length > 0) {
      setOutboxAnnouncement(newlyFailed[newlyFailed.length - 1]);
    }
  }, [outbox]);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    const mentionIds = idsIn(trimmed, mentionCandidates);
    const accepted = onSend(trimmed, mentionIds.length > 0 ? mentionIds : undefined);
    if (accepted) {
      setDraft('');
    }
  }

  const isLoadingOlder = olderStatus === 'loading';
  const isEmpty = !isLoading && !isError && messages.length === 0 && outbox.length === 0;
  const liveAnnouncement = [historyAnnouncement, outboxAnnouncement].filter(Boolean).join(' ');

  return (
    <section
      aria-label="Group chat"
      className={`bg-surface-1 border border-line rounded-2xl flex flex-col overflow-hidden ${
        fillHeight
          ? 'flex-1 min-h-0'
          : 'h-[calc(100dvh-340px)] min-h-[340px] lg:h-[calc(100dvh-260px)] lg:min-h-[440px] lg:max-h-[760px]'
      }`}
    >
      <PinnedSession
        lastSession={lastSession}
        status={lastSessionStatus}
        onRetry={onRetryLastSession}
      />

      <div
        ref={(el) => {
          listRef.current = el;
          if (scrollContainerRef) {
            scrollContainerRef.current = el;
          }
        }}
        tabIndex={-1}
        style={{ overflowAnchor: 'none' }}
        className="overflow-y-auto flex-1 min-h-0 p-4 space-y-4 focus:outline-none"
      >
        {hasOlder && (
          <div className="space-y-2">
            {olderStatus === 'failed' && (
              <p className="bg-danger-tint text-danger rounded-xl px-3 py-2 text-xs text-center">
                We could not load older messages.
              </p>
            )}
            <Button
              ref={loadBtnRef}
              type="button"
              variant="secondary"
              className="w-full"
              aria-busy={isLoadingOlder}
              aria-disabled={isLoadingOlder}
              onClick={() => {
                if (!isLoadingOlder) onLoadOlder();
              }}
            >
              {isLoadingOlder
                ? 'Loading...'
                : olderStatus === 'failed'
                  ? 'Try again'
                  : 'Load older messages'}
            </Button>
          </div>
        )}

        {!hasOlder && reachedStart && (
          <p
            ref={startTextRef}
            tabIndex={-1}
            className="text-xs text-fg-muted text-center py-2 focus:outline-none"
          >
            This is the start of the chat.
          </p>
        )}

        {isLoading && (
          <p role="status" className="py-8 text-center text-sm text-fg-muted">
            Loading messages...
          </p>
        )}

        {isError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-danger-tint p-4 text-sm text-danger"
          >
            <span>{errorText || 'Could not load messages.'}</span>
            <Button type="button" variant="secondary" onClick={onRetry}>
              Try again
            </Button>
          </div>
        )}

        {isEmpty && (
          <p className="py-8 text-center text-sm text-fg-muted">
            No messages yet. This chat stays when a session ends.
          </p>
        )}

        {messages.map((msg, idx) => {
          const prevKey = idx > 0 ? localDateKey(messages[idx - 1].createdAt) : null;
          const dateKey = localDateKey(msg.createdAt);
          const showDateDivider = prevKey === null || dateKey !== prevKey;
          const isOwn = msg.senderUserId === myUserId;
          const senderName = msg.senderName || 'Deleted user';

          return (
            <div key={msg.id} data-message-id={msg.id} className="space-y-4">
              {showDateDivider && (
                <div className="flex items-center gap-3 py-1">
                  <span className="h-px flex-1 bg-line" aria-hidden="true" />
                  <span className="text-xs text-fg-subtle">{formatDay(msg.createdAt)}</span>
                  <span className="h-px flex-1 bg-line" aria-hidden="true" />
                </div>
              )}

              <div className="flex items-start gap-3 min-w-0">
                {msg.senderUserId ? (
                  <PersonAvatar
                    person={{
                      userId: msg.senderUserId,
                      username: '',
                      displayName: senderName,
                      avatarUrl: msg.senderAvatarUrl,
                    }}
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-3 text-fg-muted"
                  >
                    <User size={18} />
                  </span>
                )}

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="truncate font-bold text-fg" title={senderName}>
                      {senderName}
                    </span>
                    <span className="shrink-0 tabular-nums text-fg-subtle">
                      {formatMessageTime(msg.createdAt)}
                    </span>
                  </div>
                  <p className="text-sm text-fg whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-prose">
                    <MessageText
                      body={msg.body}
                      mentions={msg.mentions}
                      currentUserId={myUserId}
                    />
                  </p>
                </div>

                <ContentMenu
                  label={`Actions for message from ${senderName}`}
                  isAuthor={isOwn}
                  role={role}
                  compactOnDesktop
                  onAction={(action, trigger) => onMessageAction(action, msg, trigger)}
                  onPin={onPinMessage ? (trigger) => onPinMessage(msg, trigger) : undefined}
                />
              </div>
            </div>
          );
        })}

        {outbox.length > 0 && (
          <div className="space-y-4">
            {outbox.map((item) => {
              const isFailed = item.state === 'failed';
              const canRetry = isFailed && item.code !== 'MESSAGE_NOT_FOUND';
              return (
                <div
                  key={item.clientMessageId}
                  className={isFailed ? 'space-y-2' : 'space-y-1 opacity-80'}
                >
                  <div
                    className={`rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
                      isFailed
                        ? 'bg-danger-tint border border-danger text-fg'
                        : 'bg-primary-tint text-fg'
                    }`}
                  >
                    {item.body}
                  </div>
                  {isFailed ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex items-center gap-1 text-xs text-danger">
                        <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
                        <span>Not sent</span>
                        {item.reason && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{item.reason}</span>
                          </>
                        )}
                      </p>
                      <div className="flex items-center gap-2">
                        {canRetry && (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => onRetryOutbox(item.clientMessageId)}
                          >
                            Retry
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => onDeleteOutbox(item.clientMessageId)}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-fg-muted">Sending...</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {!isAtBottom && (
        <div className="shrink-0 border-t border-line bg-surface-1 px-4 py-2">
          <Button type="button" variant="soft" onClick={jumpToBottom} className="w-full">
            Go to newest
          </Button>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-line bg-surface-1 p-4"
      >
        <div className="flex items-center gap-2">
          <ChatInput
            id="group-chat-input"
            label="Group chat message"
            value={draft}
            onChange={setDraft}
            mentionCandidates={mentionCandidates}
            placeholder="Send a message..."
          />
          <Button
            type="submit"
            variant="secondary"
            size="icon"
            aria-label="Send message"
            title="Send message"
          >
            <Send size={18} aria-hidden="true" />
          </Button>
        </div>
      </form>
    </section>
  );
};
