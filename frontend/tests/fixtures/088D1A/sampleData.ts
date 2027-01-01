import type { AvatarAppearance } from '@nexus/contracts';
import type { HallTable } from '../../../src/features/hall-integration/view';

export const FIXTURE_LOOK: AvatarAppearance = {
  skin: 1,
  face: 'A',
  body: 'Regular',
  hair: 'Tousled',
  hairColor: 'hair_black',
  top: 'Sweater',
  topColor: 'rust',
  bottom: 'Trousers',
  bottomColor: 'charcoal',
  acc: ['Headphones', 'Backpack'],
  shoes: 'shoe_green',
  packColor: 'pack',
  hatColor: 'beanie',
};

export const FIXTURE_TABLES: HallTable[] = [
  {
    roomId: '11111111-1111-4111-8111-111111111111',
    title: 'Algorithms Practice',
    topic: 'Algorithms',
    description: 'Graphs, trees, and dynamic programming.',
    hostName: 'Lan',
    state: 'focusing',
    online: 3,
    capacity: 6,
    anchorId: 'L1',
    seats: [
      { seatId: 's01', name: 'Lan', look: FIXTURE_LOOK },
      { seatId: 's02', name: 'Minh', look: { ...FIXTURE_LOOK, hair: 'Braids', set: 'Winter' } },
      { seatId: 's03', name: null, look: null },
    ],
    matches: true,
  },
  {
    roomId: '22222222-2222-4222-8222-222222222222',
    title: 'Linear Algebra Sprint',
    topic: 'Mathematics',
    description: 'Eigenvalues and vector spaces.',
    hostName: 'Huy',
    state: 'open',
    online: 2,
    capacity: 8,
    anchorId: 'L2',
    seats: [
      { seatId: 's01', name: 'Huy', look: { ...FIXTURE_LOOK, hair: 'Afro', set: 'Academy' } },
      { seatId: 's02', name: 'Trang', look: { ...FIXTURE_LOOK, hair: 'Wolf', set: 'Raincoat' } },
    ],
    matches: true,
  },
  {
    roomId: '33333333-3333-4333-8333-333333333333',
    title: 'Quiet Reading Corner',
    topic: 'Literature',
    description: null,
    hostName: 'Mai',
    state: 'break',
    online: 0,
    capacity: 10,
    anchorId: 'L3',
    seats: [],
    matches: true,
  },
];

const hairs = ['Tousled', 'Curly', 'Bob', 'Bun', 'Long', 'Crop', 'Ponytail', 'Braids', 'Afro', 'TwoBlock', 'Wolf', 'HalfBun'] as const;
const sets = ['AoDai', 'Academy', 'Scholar', 'Astronaut', 'Cat', 'Raincoat', 'Gardener', 'Winter', undefined] as const;
const accessories = ['Glasses', 'Beanie', 'Headphones', 'Backpack'] as const;

export const MIXED_TABLES: HallTable[] = Array.from({ length: 10 }, (_, t) => ({
  ...FIXTURE_TABLES[t % FIXTURE_TABLES.length],
  roomId: `${t}0000000-1111-4111-8111-111111111111`,
  anchorId: `L${t + 1}` as HallTable['anchorId'],
  title: t < FIXTURE_TABLES.length ? FIXTURE_TABLES[t].title : `Reading table ${t + 1}`,
  online: 10,
  capacity: 20,
  seats: Array.from({ length: 10 }, (_, chair) => {
    const n = t * 10 + chair;
    const set = sets[n % sets.length];
    return {
      seatId: `s${String(chair + 1).padStart(2, '0')}` as NonNullable<HallTable['seats']>[number]['seatId'],
      name: `Learner ${n + 1}`,
      look: { ...FIXTURE_LOOK, hair: hairs[n % hairs.length], acc: [accessories[Math.floor(n / 9) % accessories.length]], ...(set && { set }) },
    };
  }),
}));
