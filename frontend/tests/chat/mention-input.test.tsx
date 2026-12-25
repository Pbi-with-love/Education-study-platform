import React, { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ChatInput } from '../../src/features/chat/ChatInput';
import type { MentionCandidate } from '../../src/features/chat/mentions';

const candidates: MentionCandidate[] = [
  { userId: 'u-maya', username: 'mayachen', displayName: 'Maya Chen', avatarUrl: null },
  { userId: 'u-sam', username: 'sam lee', displayName: 'Sam Lee', avatarUrl: null },
  { userId: 'u-zoe', username: 'zoe', displayName: 'Zoe Park', avatarUrl: null },
];

function Harness({
  onSubmit = vi.fn(),
  people = candidates,
}: {
  onSubmit?: (value: string) => void;
  people?: MentionCandidate[];
}) {
  const [value, setValue] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(value);
      }}
    >
      <ChatInput
        id="test-chat-input"
        label="Chat message"
        value={value}
        onChange={setValue}
        placeholder="Send a message..."
        mentionCandidates={people}
      />
      <button type="submit">Send</button>
    </form>
  );
}

describe('ChatInput with MentionList', () => {
  it('opens on @, filters by displayName and username, and picks with ArrowDown + Enter without submitting', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);

    const input = screen.getByRole('combobox', { name: 'Chat message' });
    expect(input).toHaveAttribute('aria-expanded', 'false');

    await user.type(input, 'hi @');
    expect(input).toHaveAttribute('aria-expanded', 'true');
    const listbox = screen.getByRole('listbox');
    expect(input).toHaveAttribute('aria-controls', listbox.id);
    expect(screen.getAllByRole('option')).toHaveLength(3);

    await user.keyboard('{ArrowDown}{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(input).toHaveValue('hi @sam lee ');
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('picks with Tab and keeps focus in the field', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole('combobox', { name: 'Chat message' });

    await user.type(input, '@park');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option', { name: /Zoe Park/ })).toBeInTheDocument();

    await user.keyboard('{Tab}');
    expect(input).toHaveValue('@zoe ');
    expect(input).toHaveFocus();
  });

  it('closes on Escape leaving the text, and Enter submits only when the list is closed', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    const input = screen.getByRole('combobox', { name: 'Chat message' });

    await user.type(input, 'hi @ma');
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).toHaveValue('hi @ma');
    expect(input).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledWith('hi @ma');
  });

  it('picks by pointer/touch click and keeps focus in the input', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole('combobox', { name: 'Chat message' });

    await user.type(input, '@');
    const option = screen.getByRole('option', { name: /Maya Chen/ });
    await user.click(option);
    expect(input).toHaveValue('@mayachen ');
    expect(input).toHaveFocus();
  });
});
