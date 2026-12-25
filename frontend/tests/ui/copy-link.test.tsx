import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CopyLinkField, useCopyLink } from '../../src/components/ui/copy-link';

const URL = 'http://localhost/groups/g1?invite=abc';

function Harness() {
  const { copy, needsManualCopy, shortcutText } = useCopyLink();
  const input = useRef<HTMLInputElement | null>(null);
  return (
    <>
      <CopyLinkField
        ref={(el) => {
          input.current = el;
        }}
        url={URL}
        label="Invite link"
        manual={needsManualCopy === 'link'}
        hint={shortcutText}
        note="Works until 1 Jan 2027"
      />
      <button type="button" onClick={() => void copy(URL, 'link', input.current)}>
        Copy link
      </button>
    </>
  );
}

const original = {
  width: Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'scrollWidth'),
  left: Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'scrollLeft'),
};
const scrolled = new WeakMap<HTMLInputElement, number>();

beforeEach(() => {
  Object.defineProperty(HTMLInputElement.prototype, 'scrollWidth', {
    configurable: true,
    get: () => 500,
  });
  Object.defineProperty(HTMLInputElement.prototype, 'scrollLeft', {
    configurable: true,
    get(this: HTMLInputElement) {
      return scrolled.get(this) ?? 0;
    },
    set(this: HTMLInputElement, value: number) {
      scrolled.set(this, value);
    },
  });
});

afterEach(() => {
  for (const [key, descriptor] of [
    ['scrollWidth', original.width],
    ['scrollLeft', original.left],
  ] as const) {
    if (descriptor) Object.defineProperty(HTMLInputElement.prototype, key, descriptor);
    else Reflect.deleteProperty(HTMLInputElement.prototype, key);
  }
});

describe('copy link field', () => {
  it('shows the link read-only, scrolled to its end, with the note', () => {
    render(<Harness />);
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Invite link' });
    expect(field.value).toBe(URL);
    expect(field.readOnly).toBe(true);
    expect(field.scrollLeft).toBe(500);
    expect(screen.getByText('Works until 1 Jan 2027')).toBeInTheDocument();
    expect(screen.queryByText(/Press .*C to copy/)).not.toBeInTheDocument();
  });

  it('copies the link without a hint', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(write).toHaveBeenCalledWith(URL);
    expect(screen.queryByText(/Press .*C to copy/)).not.toBeInTheDocument();
  });

  it('focuses and selects the link when the clipboard refuses, again on a second try', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    render(<Harness />);
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Invite link' });
    const button = screen.getByRole('button', { name: 'Copy link' });

    await user.click(button);
    await waitFor(() => expect(field).toHaveFocus());
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(URL.length);
    expect(screen.getByText(/Press .*C to copy/)).toBeInTheDocument();

    await user.click(button);
    await waitFor(() => expect(field).toHaveFocus());
  });
});
