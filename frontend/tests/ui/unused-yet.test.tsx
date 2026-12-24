import React, { useState } from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { render } from '../helpers/render';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../src/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../../src/components/ui/sheet';

function SelectDemo() {
  const [value, setValue] = useState('');
  return (
    <div>
      <Select value={value} onValueChange={setValue}>
        <SelectTrigger aria-label="Topic filter">
          <SelectValue placeholder="Choose topic" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="algorithms">Algorithms</SelectItem>
          <SelectItem value="systems">Systems</SelectItem>
          <SelectItem value="frontend">Frontend</SelectItem>
        </SelectContent>
      </Select>
      <p data-testid="selected-value">{value}</p>
    </div>
  );
}

function SheetDemo() {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <button type="button">Preview room</button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Room Preview</SheetTitle>
          <SheetDescription>Inspect room details before joining.</SheetDescription>
        </SheetHeader>
      </SheetContent>
    </Sheet>
  );
}

describe('UI primitives reserved for upcoming specs (Spec 021)', () => {
  it('Select opens, moves by arrow keys, and picks a value', async () => {
    const user = userEvent.setup();
    render(<SelectDemo />);

    const trigger = screen.getByRole('combobox', { name: /Topic filter/i });
    trigger.focus();
    await user.keyboard('{ArrowDown}');

    expect(await screen.findByRole('option', { name: 'Algorithms' })).toBeInTheDocument();
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(screen.getByTestId('selected-value')).toHaveTextContent('systems');
    });
  });

  it('Sheet opens as a named dialog and closes with Escape', async () => {
    const user = userEvent.setup();
    render(<SheetDemo />);

    const trigger = screen.getByRole('button', { name: /Preview room/i });
    await user.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: /Room Preview/i });
    expect(dialog).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
