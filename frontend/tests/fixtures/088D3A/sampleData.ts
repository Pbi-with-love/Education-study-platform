import { roomSeatingSchema, type RoomSeating } from '@nexus/contracts';

const appearance = {
  skin: 2,
  face: 'A',
  hair: 'Tousled',
  hairColor: 'hair_chest',
  top: 'Sweater',
  topColor: 'rust',
  bottom: 'Trousers',
  bottomColor: 'charcoal',
  acc: ['Headphones', 'Backpack'],
};

const looks = [
  { ...appearance, skin: 3, hair: 'Bob', set: 'Academy', acc: [] },
  { ...appearance, skin: 4, hair: 'Braids', topColor: 'blue', acc: [] },
  { ...appearance, hair: 'Curly', top: 'Hoodie', topColor: 'sage', acc: ['Glasses'] },
  { ...appearance, set: 'Cat', acc: [] },
  { ...appearance, hair: 'Bun', top: 'Cardigan', topColor: 'berry', acc: ['Beanie'] },
  appearance,
  { ...appearance, topColor: 'mustard' },
];

export function seatingAt(seatRevision: number, chairs: number[]): RoomSeating {
  return roomSeatingSchema.parse({
    roomId: '00000000-0000-4000-8000-000000000001',
    sessionId: '00000000-0000-4000-8000-000000000002',
    seatRevision,
    seats: chairs.map((chair) => ({
      seatId: `s${String(chair).padStart(2, '0')}`,
      userId: `00000000-0000-4000-8000-0000000000${String(chair).padStart(2, '0')}`,
      connected: true,
      look: { catalogVersion: 1, revision: 1, appearance: looks[(chair - 1) % looks.length] },
    })),
  });
}
