import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useChatScroll } from '../../src/features/room/hooks/useChatScroll';
import type { OutboxMessage, RoomMessage } from '../../src/features/room/state/roomReducer';

const message = (id: string, senderUserId: string) => ({ id, senderUserId }) as RoomMessage;
const entry = (state: OutboxMessage['state']) =>
  ({ clientMessageId: 'c1', body: 'hi', state }) as OutboxMessage;

function Chat({ messages, outbox }: { messages: RoomMessage[]; outbox: OutboxMessage[] }) {
  const { listRef } = useChatScroll({
    messages,
    outbox,
    currentUserId: 'me',
    isActive: true,
    isVisible: true,
    activeTab: 'chat',
    chatLocked: false,
    isLive: true,
    hasOlder: false,
    olderStatus: 'idle',
  });
  return <div ref={listRef} data-testid="list" />;
}

describe('hooks/useChatScroll', () => {
  const theirs = message('m1', 'other');

  function setup() {
    const view = render(<Chat messages={[theirs]} outbox={[]} />);
    const list = view.getByTestId('list');
    Object.defineProperty(list, 'scrollTop', { writable: true, value: 0 });
    Object.defineProperty(list, 'clientHeight', { value: 100 });
    Object.defineProperty(list, 'scrollHeight', { writable: true, value: 1000 });
    const scrollTo = (top: number) => {
      list.scrollTop = top;
      fireEvent.scroll(list);
    };
    view.rerender(<Chat messages={[theirs]} outbox={[]} />);
    return { view, list, scrollTo };
  }

  it('leaves someone who scrolled up where they are when a send fails or is acked', () => {
    const { view, list, scrollTo } = setup();
    view.rerender(<Chat messages={[theirs]} outbox={[entry('pending')]} />);
    expect(list.scrollTop).toBe(1000);
    scrollTo(200);

    view.rerender(<Chat messages={[theirs]} outbox={[entry('failed')]} />);
    expect(list.scrollTop).toBe(200);

    view.rerender(<Chat messages={[theirs, message('m2', 'me')]} outbox={[]} />);
    expect(list.scrollTop).toBe(200);
  });

  it('keeps a failed last message and its Retry in view for someone at the bottom', () => {
    const { view, list, scrollTo } = setup();
    view.rerender(<Chat messages={[theirs]} outbox={[entry('pending')]} />);
    scrollTo(900);
    Object.assign(list, { scrollHeight: 1040 });

    view.rerender(<Chat messages={[theirs]} outbox={[entry('failed')]} />);
    expect(list.scrollTop).toBe(1040);
  });
});
