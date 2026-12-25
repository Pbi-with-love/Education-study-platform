import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ReasonDialog } from '../../src/components/ui/reason-dialog';

type Submit = (reason: string) => Promise<string | null>;

function Harness({ onSubmit, removeOpener = false }: { onSubmit: Submit; removeOpener?: boolean }) {
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  return (
    <>
      <h2 ref={heading} tabIndex={-1}>
        Reports
      </h2>
      {!gone && (
        <button ref={opener} type="button" onClick={() => setOpen(true)}>
          Open
        </button>
      )}
      <ReasonDialog
        open={open}
        title="Close Graph sprint?"
        text={['Everyone inside is sent out. This cannot be undone.']}
        confirmLabel="Close room"
        busyLabel="Closing..."
        destructive
        onSubmit={async (reason) => {
          const answer = await onSubmit(reason);
          if (removeOpener && answer === null) setGone(true);
          return answer;
        }}
        onClose={() => setOpen(false)}
        onAfterCloseFocus={() => (opener.current?.isConnected ? opener.current : heading.current)?.focus()}
      />
    </>
  );
}

async function openDialog(props: Parameters<typeof Harness>[0]) {
  const user = userEvent.setup();
  render(<Harness {...props} />);
  await user.click(screen.getByRole('button', { name: 'Open' }));
  const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Reason' });
  const confirm = () => screen.getByRole('button', { name: 'Close room' });
  return { user, field, confirm };
}

describe('reason dialog', () => {
  it('names the action, starts in the field and says who reads the text', async () => {
    const { field } = await openDialog({ onSubmit: vi.fn<Submit>() });
    expect(screen.getByRole('dialog', { name: 'Close Graph sprint?' })).toBeInTheDocument();
    expect(screen.getByText('Everyone inside is sent out. This cannot be undone.')).toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(field).toHaveAccessibleDescription('All admins can read this in the log.');
    expect(field).not.toHaveAttribute('maxlength');
    expect(screen.getByText('0 / 500')).toBeInTheDocument();
  });

  it('asks for a text before it sends', async () => {
    const onSubmit = vi.fn<Submit>();
    const { user, field, confirm } = await openDialog({ onSubmit });
    await user.type(field, '   ');
    await user.click(confirm());
    expect(screen.getByRole('alert')).toHaveTextContent('Write a reason.');
    expect(field).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('counts code points after trimming: 500 is sent, 501 is not', async () => {
    const onSubmit = vi.fn<Submit>().mockResolvedValue(null);
    const { user, field, confirm } = await openDialog({ onSubmit });
    const emoji = '😀';
    await user.click(field);
    await user.paste(`${emoji.repeat(501)}`);
    expect(screen.getByText('501 / 500')).toBeInTheDocument();
    await user.click(confirm());
    expect(screen.getByRole('alert')).toHaveTextContent('Use at most 500 characters.');
    expect(field).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.clear(field);
    await user.paste(`  ${emoji.repeat(500)}  `);
    expect(screen.getByText('500 / 500')).toBeInTheDocument();
    await user.click(confirm());
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(emoji.repeat(500));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sends once for two clicks, and stays busy and open until the answer', async () => {
    let answer: (value: string | null) => void = () => {};
    const onSubmit = vi.fn<Submit>(() => new Promise((resolve) => (answer = resolve)));
    const { user, field, confirm } = await openDialog({ onSubmit });
    await user.type(field, 'Spam');
    await user.dblClick(confirm());
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Closing...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(field).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await act(async () => answer(null));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the dialog and the text after a refusal, and starts empty next time', async () => {
    const onSubmit = vi.fn<Submit>().mockResolvedValue('This room is closed already.');
    const { user, field, confirm } = await openDialog({ onSubmit });
    await user.type(field, 'Spam');
    await user.click(confirm());
    expect(screen.getByRole('alert')).toHaveTextContent('This room is closed already.');
    expect(field).toHaveValue('Spam');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveValue('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('gives the focus back to the opener', async () => {
    const { user } = await openDialog({ onSubmit: vi.fn<Submit>() });
    await user.keyboard('{Escape}');
    expect(await screen.findByRole('button', { name: 'Open' })).toHaveFocus();
  });

  it('moves the focus to the heading when the opener is gone', async () => {
    const onSubmit = vi.fn<Submit>().mockResolvedValue(null);
    const { user, field, confirm } = await openDialog({ onSubmit, removeOpener: true });
    await user.type(field, 'Spam');
    await user.click(confirm());
    await vi.waitFor(() => expect(screen.getByRole('heading', { name: 'Reports' })).toHaveFocus());
  });
});
