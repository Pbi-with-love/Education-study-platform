import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RoomCard } from '../../src/features/explore/components/RoomCard';
import { fixturePublicRoom } from '../helpers/fixtures';

const line = (roomType: string) => {
  render(<RoomCard room={{ ...fixturePublicRoom, roomType }} onView={() => {}} />);
  return screen.getByText(/Algorithms/).textContent;
};

describe('the Explore card shows the room type the server sends', () => {
  it.each([
    ['focus', 'Focus'],
    ['discussion', 'Discussion'],
    ['chill', 'Chill'],
  ])('%s is shown as %s', (roomType, name) => {
    expect(line(roomType)).toBe(`Algorithms · Intermediate · ${name}`);
  });

  it.each(['mixed', 'private', 'toString', ''])('"%s" shows no type', (roomType) => {
    expect(line(roomType)).toBe('Algorithms · Intermediate');
  });
});
