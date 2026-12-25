import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CreateRoomForm } from '../../src/features/room/components/create/CreateRoomForm';
import {
  initialCreateRoom,
  toCreatePayload,
  validateCreateRoom,
} from '../../src/features/room/state/createRoom';

describe('create room state', () => {
  it('creates the payload for every choice', () => {
    const values = {
      ...initialCreateRoom,
      title: '  Graph Sprint  ',
      topic: 'Algorithms',
      description: 'Practice together',
      difficultyLevel: 'advanced' as const,
      roomType: 'chill' as const,
      visibility: 'private' as const,
      maxCapacity: 20,
    };

    expect(toCreatePayload(values)).toEqual({
      title: 'Graph Sprint',
      topic: 'Algorithms',
      description: 'Practice together',
      difficultyLevel: 'advanced',
      roomType: 'chill',
      visibility: 'private',
      maxCapacity: 20,
    });
  });

  it.each([1, 21, 2.5, '', ''])(
    'rejects capacity %s',
    (maxCapacity) => {
      expect(validateCreateRoom({
        ...initialCreateRoom,
        title: 'Study',
        maxCapacity,
      }).maxCapacity).toBe('Choose a number from 2 to 20.');
    },
  );

  it('accepts capacities 2 and 20 and reports field errors', () => {
    expect(validateCreateRoom({
      ...initialCreateRoom,
      title: 'Study',
      maxCapacity: 2,
    }).maxCapacity).toBeUndefined();
    expect(validateCreateRoom({
      ...initialCreateRoom,
      title: 'Study',
      maxCapacity: 20,
    }).maxCapacity).toBeUndefined();
    expect(validateCreateRoom(initialCreateRoom).title).toBe('Please add a room title.');
  });
});

describe('CreateRoomForm', () => {
  it('shows private admin text only for private rooms and focuses the first error', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CreateRoomForm
        values={{ ...initialCreateRoom, visibility: 'public' }}
        onChange={onChange}
        topics={['Algorithms']}
        isBusy={false}
        serverError=""
        onSubmit={vi.fn()}
      />,
    );

    const publicLabel = screen.getByLabelText(/^Public/).closest('label')!;
    const privateLabel = screen.getByLabelText(/^Private/).closest('label')!;
    expect(publicLabel.textContent).not.toMatch(/Admins of Nexus can look into this room/);
    expect(privateLabel.textContent).toMatch(/Admins of Nexus can look into this room/);
    rerender(
      <CreateRoomForm
        values={{ ...initialCreateRoom, visibility: 'private' }}
        onChange={onChange}
        topics={['Algorithms']}
        isBusy={false}
        serverError=""
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.getByLabelText(/^Public/).closest('label')!.textContent).not.toMatch(
      /Admins of Nexus can look into this room/,
    );
    expect(screen.getByLabelText(/^Private/).closest('label')!.textContent).toMatch(
      /Admins of Nexus can look into this room/,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Create room and enter' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Room title'));
  });

  it('keeps server refusal text and input values', () => {
    const values = {
      ...initialCreateRoom,
      title: 'My retained room',
    };
    render(
      <CreateRoomForm
        values={values}
        onChange={vi.fn()}
        topics={[]}
        isBusy={false}
        serverError="Title is required."
        onSubmit={vi.fn()}
      />,
    );

    expect(screen.getByLabelText('Room title')).toHaveValue('My retained room');
    expect(screen.getByRole('alert')).toHaveTextContent('Title is required.');
  });
});
