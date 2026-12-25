import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const AT_BOTTOM_THRESHOLD_PX = 80;
const TOP_LOAD_THRESHOLD_PX = 100;

interface ScrollAnchor {
  id: string;
  offset: number;
}

export interface ChatScrollOutboxItem {
  clientMessageId: string;
  state: 'sending' | 'failed';
  reason?: string;
  code?: string;
}

interface UseChatScrollOptions {
  messages: readonly { id: string }[];
  outbox: readonly ChatScrollOutboxItem[];
  isActive: boolean;
  isVisible: boolean;
  activeTab: string;
  chatLocked: boolean;
  isLive: boolean;
  hasOlder: boolean;
  olderStatus: 'idle' | 'loading' | 'failed';
  onLoadOlderMessages?: () => void;
}

function captureAnchor(list: HTMLDivElement): ScrollAnchor | null {
  const listTop = list.getBoundingClientRect().top;
  const items = list.querySelectorAll<HTMLElement>('[data-message-id]');
  for (const el of items) {
    const rect = el.getBoundingClientRect();
    if (rect.bottom > listTop) {
      const id = el.dataset.messageId;
      if (id) {
        return { id, offset: rect.top - listTop };
      }
    }
  }
  const first = items[0];
  if (first?.dataset.messageId) {
    return {
      id: first.dataset.messageId,
      offset: first.getBoundingClientRect().top - listTop,
    };
  }
  return null;
}

export function useChatScroll({
  messages,
  outbox,
  isActive,
  isVisible,
  activeTab,
  chatLocked,
  isLive,
  hasOlder,
  olderStatus,
  onLoadOlderMessages,
}: UseChatScrollOptions) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const isAtBottomRef = useRef(true);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const savedScrollTopRef = useRef<number | null>(null);
  const prevFirstMessageIdRef = useRef<string | null>(null);
  const prevLastMessageIdRef = useRef<string | null>(null);
  const outboxSignature = outbox
    .map((item) => `${item.clientMessageId}:${item.state}:${item.reason ?? ''}:${item.code ?? ''}`)
    .join('|');
  const prevOutboxSignatureRef = useRef(outboxSignature);
  const prevOutboxIdsRef = useRef(new Set(outbox.map((item) => item.clientMessageId)));
  const prevOlderStatusRef = useRef<'idle' | 'loading' | 'failed'>(olderStatus);
  const anchorRef = useRef<ScrollAnchor | null>(null);
  const programmaticTargetRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const latestRef = useRef({
    isLive,
    hasOlder,
    olderStatus,
    onLoadOlderMessages,
  });
  latestRef.current = {
    isLive,
    hasOlder,
    olderStatus,
    onLoadOlderMessages,
  };

  const setScrollTop = useCallback((list: HTMLDivElement, top: number) => {
    list.scrollTop = top;
    programmaticTargetRef.current = list.scrollTop;
    savedScrollTopRef.current = list.scrollTop;
    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current);
    }
    if (typeof requestAnimationFrame === 'function') {
      rafIdRef.current = requestAnimationFrame(() => {
        programmaticTargetRef.current = null;
        rafIdRef.current = null;
      });
    } else {
      programmaticTargetRef.current = null;
    }
  }, []);

  useLayoutEffect(() => {
    const list = listRef.current;
    const prevOlderStatus = prevOlderStatusRef.current;
    prevOlderStatusRef.current = olderStatus;

    if (!list || list.clientHeight === 0) return;

    const firstId = messages[0]?.id ?? null;
    const prevFirstId = prevFirstMessageIdRef.current;
    const lastId = messages[messages.length - 1]?.id ?? null;
    const prevLastId = prevLastMessageIdRef.current;

    const isNewMessage = lastId !== null && lastId !== prevLastId;
    const outboxChanged = outboxSignature !== prevOutboxSignatureRef.current;
    const isSending = outbox.some((item) => !prevOutboxIdsRef.current.has(item.clientMessageId));

    const anchor = anchorRef.current;
    const hasPrepend =
      prevFirstId !== null &&
      firstId !== null &&
      firstId !== prevFirstId &&
      (messages.some((m) => m.id === prevFirstId) ||
        (anchor !== null && messages.some((m) => m.id === anchor.id)));

    prevFirstMessageIdRef.current = firstId;
    prevLastMessageIdRef.current = lastId;
    prevOutboxSignatureRef.current = outboxSignature;
    prevOutboxIdsRef.current = new Set(outbox.map((item) => item.clientMessageId));

    if (hasPrepend && anchor && (!isAtBottomRef.current || prevOlderStatus === 'loading')) {
      const anchorEl = Array.from(list.querySelectorAll<HTMLElement>('[data-message-id]')).find(
        (el) => el.dataset.messageId === anchor.id,
      );
      if (anchorEl) {
        const listTop = list.getBoundingClientRect().top;
        const currentOffset = anchorEl.getBoundingClientRect().top - listTop;
        const delta = currentOffset - anchor.offset;
        if (Math.abs(delta) > 0.5) {
          setScrollTop(list, list.scrollTop + delta);
        }
      }
      const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight <= AT_BOTTOM_THRESHOLD_PX;
      isAtBottomRef.current = atBottom;
      setIsAtBottom(atBottom);
      anchorRef.current = captureAnchor(list);
      return;
    }

    // Only a new send pulls down someone who scrolled up; an ack or a failure does not.
    if (outboxChanged && (isSending || isAtBottomRef.current)) {
      setScrollTop(list, list.scrollHeight);
      isAtBottomRef.current = true;
      setIsAtBottom(true);
      anchorRef.current = captureAnchor(list);
      return;
    }

    if (prevLastId === null) {
      if (isAtBottomRef.current) {
        setScrollTop(list, list.scrollHeight);
      } else if (savedScrollTopRef.current !== null) {
        setScrollTop(list, savedScrollTopRef.current);
      }
      anchorRef.current = captureAnchor(list);
      return;
    }

    if (isNewMessage) {
      if (isAtBottomRef.current) {
        setScrollTop(list, list.scrollHeight);
        isAtBottomRef.current = true;
        setIsAtBottom(true);
      }
      anchorRef.current = captureAnchor(list);
      return;
    }

    if (isAtBottomRef.current) {
      setScrollTop(list, list.scrollHeight);
    } else if (anchor) {
      const anchorEl = Array.from(list.querySelectorAll<HTMLElement>('[data-message-id]')).find(
        (el) => el.dataset.messageId === anchor.id,
      );
      if (anchorEl) {
        const listTop = list.getBoundingClientRect().top;
        const currentOffset = anchorEl.getBoundingClientRect().top - listTop;
        const delta = currentOffset - anchor.offset;
        if (Math.abs(delta) > 0.5) {
          setScrollTop(list, list.scrollTop + delta);
        }
      } else if (savedScrollTopRef.current !== null) {
        setScrollTop(list, savedScrollTopRef.current);
      }
    } else if (savedScrollTopRef.current !== null) {
      setScrollTop(list, savedScrollTopRef.current);
    }
    anchorRef.current = captureAnchor(list);
  }, [
    activeTab,
    chatLocked,
    isActive,
    isVisible,
    messages,
    olderStatus,
    outbox,
    outboxSignature,
    setScrollTop,
  ]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let prevHeight = list.clientHeight;

    const handleScroll = () => {
      if (list.clientHeight === 0) return;
      if (
        programmaticTargetRef.current !== null &&
        Math.abs(list.scrollTop - programmaticTargetRef.current) < 1
      ) {
        programmaticTargetRef.current = null;
        return;
      }
      programmaticTargetRef.current = null;

      savedScrollTopRef.current = list.scrollTop;
      const atBottom =
        list.scrollHeight - list.scrollTop - list.clientHeight <= AT_BOTTOM_THRESHOLD_PX;
      isAtBottomRef.current = atBottom;
      setIsAtBottom(atBottom);
      anchorRef.current = captureAnchor(list);

      const {
        isLive: live,
        hasOlder: more,
        olderStatus: status,
        onLoadOlderMessages: load,
      } = latestRef.current;
      if (live && more && status === 'idle' && list.scrollTop <= TOP_LOAD_THRESHOLD_PX) {
        load?.();
      }
    };

    list.addEventListener('scroll', handleScroll, { passive: true });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        const nextHeight = list.clientHeight;
        if (nextHeight > 0 && isAtBottomRef.current) {
          setScrollTop(list, list.scrollHeight);
        } else if (nextHeight > 0 && prevHeight === 0 && savedScrollTopRef.current !== null) {
          setScrollTop(list, savedScrollTopRef.current);
        }
        prevHeight = nextHeight;
        if (nextHeight > 0) {
          anchorRef.current = captureAnchor(list);
        }
      });
      observer.observe(list);
    }

    return () => {
      list.removeEventListener('scroll', handleScroll);
      observer?.disconnect();
      if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [setScrollTop]);

  const jumpToBottom = useCallback(() => {
    const list = listRef.current;
    if (list) {
      setScrollTop(list, list.scrollHeight);
      anchorRef.current = captureAnchor(list);
      list.focus();
    }
    isAtBottomRef.current = true;
    setIsAtBottom(true);
  }, [setScrollTop]);

  return {
    listRef,
    isAtBottom,
    jumpToBottom,
  };
}
